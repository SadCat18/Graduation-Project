package com.skatehub.board;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.InetAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.Flow;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;

@Service
public class OfficialGearFeedService {
    private static final int MAX_BYTES = 524_288;
    private static final int MAX_ITEMS = 100;
    private static final Pattern JSON_LD = Pattern.compile(
            "<script\\b[^>]*\\btype\\s*=\\s*[\"']application/ld\\+json[\"'][^>]*>(.*?)</script\\s*>",
            Pattern.CASE_INSENSITIVE | Pattern.DOTALL);
    private static final Pattern FEED_KEY = Pattern.compile("[a-z0-9][a-z0-9_-]{0,39}");
    private static final Set<String> KINDS = Set.of("NEW_MODEL", "CORRECTION", "PRICE_UPDATE");

    private final OfficialGearFeedProperties properties;
    private final GearUpdateService proposals;
    private final ObjectMapper mapper;
    private final Clock clock;
    private final FeedReader reader;
    private static final HttpClient CLIENT = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NEVER)
            .connectTimeout(Duration.ofSeconds(5)).build();
    private volatile List<FeedStatus> lastRun = List.of();

    @Autowired
    public OfficialGearFeedService(OfficialGearFeedProperties properties, GearUpdateService proposals, ObjectMapper mapper) {
        this(properties, proposals, mapper, Clock.system(ZoneId.of("Asia/Shanghai")), OfficialGearFeedService::fetchOfficial);
    }

    OfficialGearFeedService(OfficialGearFeedProperties properties, GearUpdateService proposals, ObjectMapper mapper,
                            Clock clock, FeedReader reader) {
        this.properties = properties;
        this.proposals = proposals;
        this.mapper = mapper;
        this.clock = clock;
        this.reader = reader;
    }

    @Configuration(proxyBeanMethods = false)
    @EnableScheduling
    static class Scheduling { }

    @Scheduled(cron = "${app.gear-official.cron:0 10 4 * * *}", zone = "Asia/Shanghai")
    protected void runScheduled() {
        if (!properties.isEnabled()) return;
        List<FeedStatus> status = new ArrayList<>();
        Set<String> configuredKeys = new HashSet<>();
        for (var feed : properties.getFeeds().stream().limit(8).toList()) {
            int processed = 0;
            try {
                if (feed.getKey() == null || !FEED_KEY.matcher(feed.getKey()).matches()
                        || !configuredKeys.add(feed.getKey())) throw new IllegalArgumentException("invalid feed key");
                URI target = sourceUri(feed.getUrl(), feed.getAllowedHost());
                boolean html = feed.getFormat() == OfficialGearFeedProperties.Format.PRODUCT_JSON_LD;
                List<Candidate> candidates = parse(feed, reader.read(target, html), target, LocalDate.now(clock));
                for (Candidate entry : candidates) {
                    proposals.submitOfficialCandidate(feed.getKey(), entry.externalKey(), entry.kind(), null,
                            entry.title(), entry.details(), entry.sourceUrl(), entry.observedDate(), null);
                    processed++;
                }
                status.add(new FeedStatus(feed.getKey(), Instant.now(clock), processed, true, "已处理，待管理员审核"));
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
                status.add(new FeedStatus(feed.getKey(), Instant.now(clock), processed, false, "采集已中断"));
                break;
            } catch (Exception error) {
                status.add(new FeedStatus(feed.getKey(), Instant.now(clock), processed, false, "来源无法读取、格式变化或入队失败"));
            }
        }
        lastRun = List.copyOf(status);
    }

    private static byte[] fetchOfficial(URI target, boolean html) throws Exception {
        requirePublicAddress(target.getHost());
        var request = HttpRequest.newBuilder(target).timeout(Duration.ofSeconds(9))
                .header("Accept", html ? "text/html" : "application/json")
                .header("User-Agent", "SkateHub-EquipmentCatalog/1.0").GET().build();
        var pending = CLIENT.sendAsync(request, headers -> new BoundedBody());
        HttpResponse<byte[]> response;
        try { response = pending.get(10, TimeUnit.SECONDS); }
        finally { if (!pending.isDone()) pending.cancel(true); }
        if (response.statusCode() != 200) throw new IOException("unexpected response");
        String contentType = response.headers().firstValue("Content-Type").orElse("").toLowerCase(Locale.ROOT)
                .split(";", 2)[0].strip();
        if (!(html ? "text/html".equals(contentType) :
                "application/json".equals(contentType) || contentType.endsWith("+json"))) {
            throw new IOException("unexpected content type");
        }
        return response.body();
    }

    @FunctionalInterface
    interface FeedReader { byte[] read(URI target, boolean html) throws Exception; }

    public Map<String,Object> status() {
        return Map.of("enabled", properties.isEnabled(), "configured", properties.getFeeds().size(),
                "limit", 8, "lastRun", lastRun);
    }

    List<Candidate> parse(OfficialGearFeedProperties.Feed feed, byte[] body, URI target, LocalDate today)
            throws IOException {
        if (body.length > MAX_BYTES) throw new IOException("source exceeds limit");
        if (feed.getFormat() == OfficialGearFeedProperties.Format.PRODUCT_JSON_LD) {
            return List.of(readProductPage(body, target, today));
        }
        JsonNode root = mapper.readTree(body);
        JsonNode items = root == null ? null : root.get("items");
        if (items == null || !items.isArray() || items.isEmpty() || items.size() > MAX_ITEMS) {
            throw new IllegalArgumentException("missing or excessive items");
        }
        List<Candidate> result = new ArrayList<>();
        Set<String> ids = new HashSet<>();
        for (JsonNode node : items) {
            String id = required(node, "id", 100);
            if (!ids.add(id)) throw new IllegalArgumentException("duplicate source id");
            String kind = required(node, "kind", 24);
            if (!KINDS.contains(kind)) throw new IllegalArgumentException("unknown kind");
            String title = required(node, "title", 100);
            String details = required(node, "details", 1800);
            URI source = sourceUri(required(node, "sourceUrl", 500), feed.getAllowedHost());
            var date = LocalDate.parse(required(node, "observedDate", 10));
            if (date.isAfter(today)) throw new IllegalArgumentException("future evidence");
            result.add(candidate(id, kind, title, details, source, date, date.toString()));
        }
        return List.copyOf(result);
    }

    private Candidate readProductPage(byte[] body, URI target, LocalDate today) throws IOException {
        List<JsonNode> products = new ArrayList<>();
        var match = JSON_LD.matcher(new String(body, StandardCharsets.UTF_8));
        while (match.find()) {
            collectProducts(mapper.readTree(match.group(1)), products);
            if (products.size() > 1) throw new IllegalArgumentException("ambiguous product");
        }
        if (products.size() != 1) throw new IllegalArgumentException("no single structured product");
        JsonNode product = products.get(0);
        String title = required(product, "name", 100);
        String id = firstKnown(product, "sku", "productID", "mpn");
        if (id == null) throw new IllegalArgumentException("missing product identity");
        var facts = new TreeMap<String,String>();
        facts.put("型号标识", id);
        JsonNode brand = product.get("brand");
        String brandName = brand != null && brand.isTextual() ? brand.asText().strip() : optional(brand, "name", 100);
        if (brandName != null && !brandName.isBlank() && brandName.length() <= 100) facts.put("品牌", brandName);
        for (String attr : List.of("size", "color", "material", "model")) {
            String value = optional(product, attr, 100);
            if (value != null) facts.put(switch (attr) {
                case "size" -> "规格"; case "color" -> "颜色"; case "material" -> "材质"; default -> "系列";
            }, value);
        }
        String details = "官网结构化资料；请核对型号与规格，不采用页面标价。\n" + facts.entrySet().stream()
                .map(e -> e.getKey() + "：" + e.getValue()).collect(java.util.stream.Collectors.joining("\n"));
        return candidate(id, "NEW_MODEL", title, details, target, today, "");
    }

    private static void collectProducts(JsonNode value, List<JsonNode> matches) {
        if (value == null || matches.size() > 1) return;
        if (value.isArray()) { for (JsonNode item : value) collectProducts(item, matches); return; }
        JsonNode type = value.get("@type");
        if (type != null && (isProductType(type) || (type.isArray() &&
                java.util.stream.StreamSupport.stream(type.spliterator(), false).anyMatch(OfficialGearFeedService::isProductType)))) {
            matches.add(value);
        }
        if (value.path("@graph").isArray()) collectProducts(value.get("@graph"), matches);
    }

    private static boolean isProductType(JsonNode type) {
        return Set.of("Product", "https://schema.org/Product", "http://schema.org/Product").contains(type.asText());
    }

    private static String firstKnown(JsonNode node, String... fields) {
        for (String field : fields) {
            String value = optional(node, field, 100);
            if (value != null) return value;
        }
        return null;
    }

    private static String required(JsonNode node, String field, int max) {
        String result = optional(node, field, max);
        if (result == null) throw new IllegalArgumentException("invalid required field");
        return result;
    }

    private static String optional(JsonNode node, String field, int max) {
        JsonNode data = node == null ? null : node.get(field);
        if (data == null || !data.isTextual()) return null;
        String value = data.asText().strip();
        if (value.isBlank() || value.length() > max || value.chars().anyMatch(c -> c < 32 && c != 10)) return null;
        return value;
    }

    private Candidate candidate(String id, String kind, String title, String details, URI source, LocalDate date,
                                String datedEvidence) throws IOException {
        byte[] stablePayload = mapper.writeValueAsBytes(List.of(id, kind, title, details, source.toASCIIString(), datedEvidence));
        try {
            String digest = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(stablePayload));
            return new Candidate(digest, kind, title, details, source.toASCIIString(), date);
        } catch (java.security.NoSuchAlgorithmException impossible) { throw new IllegalStateException(impossible); }
    }

    static URI sourceUri(String raw, String allowedHost) {
        if (raw == null || raw.length() > 500 || allowedHost == null
                || !allowedHost.matches("(?i)[a-z0-9-]+(?:\\.[a-z0-9-]+)+")
                || !Character.isAlphabetic(allowedHost.charAt(allowedHost.lastIndexOf('.') + 1))) {
            throw new IllegalArgumentException("explicit public hostname required");
        }
        URI uri = URI.create(raw);
        if (!"https".equalsIgnoreCase(uri.getScheme()) || !allowedHost.equalsIgnoreCase(uri.getHost())
                || uri.getRawUserInfo() != null || uri.getRawFragment() != null
                || (uri.getPort() != -1 && uri.getPort() != 443)) throw new IllegalArgumentException("unapproved source");
        return uri;
    }

    private static void requirePublicAddress(String host) throws IOException {
        for (var address : InetAddress.getAllByName(host)) {
            byte[] b = address.getAddress();
            int first = Byte.toUnsignedInt(b[0]), second = Byte.toUnsignedInt(b[1]);
            if (address.isAnyLocalAddress() || address.isLoopbackAddress() || address.isSiteLocalAddress()
                    || address.isLinkLocalAddress() || address.isMulticastAddress()
                    || (b.length == 16 && (first & 0xFE) == 0xFC)
                    || (b.length == 4 && (first == 0 || first >= 224 || (first == 100 && second >= 64 && second <= 127)
                        || (first == 198 && (second == 18 || second == 19))))) {
                throw new IOException("public addresses only");
            }
        }
    }

    private static class BoundedBody implements HttpResponse.BodySubscriber<byte[]> {
        private final CompletableFuture<byte[]> body = new CompletableFuture<>();
        private final ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        private Flow.Subscription upstream;
        public CompletionStage<byte[]> getBody() { return body; }
        public void onSubscribe(Flow.Subscription subscription) { upstream = subscription; upstream.request(1); }
        public void onNext(List<ByteBuffer> group) {
            for (ByteBuffer bytes : group) {
                if (bytes.remaining() > MAX_BYTES - buffer.size()) {
                    upstream.cancel();
                    body.completeExceptionally(new IOException("source exceeds limit"));
                    return;
                }
                byte[] chunk = new byte[bytes.remaining()];
                bytes.get(chunk);
                buffer.writeBytes(chunk);
            }
            upstream.request(1);
        }
        public void onError(Throwable error) { body.completeExceptionally(error); }
        public void onComplete() { body.complete(buffer.toByteArray()); }
    }

    record Candidate(String externalKey, String kind, String title, String details, String sourceUrl, LocalDate observedDate) { }
    public record FeedStatus(String feedKey, Instant checkedAt, int candidatesProcessed, boolean ok, String message) { }
}
