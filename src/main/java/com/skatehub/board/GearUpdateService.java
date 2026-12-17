package com.skatehub.board;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.*;
import com.skatehub.gear.persistence.GearUpdateProposal;
import com.skatehub.gear.persistence.GearUpdateProposalRepository;
import com.skatehub.dao.SkateEquipmentRepository;
import com.skatehub.pojo.skate.SkateEquipment;
import com.skatehub.service.AdminAuditLogService;
import com.skatehub.util.PageResult;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.*;
import java.util.*;

import static com.skatehub.board.BoardDatasetValidator.*;
import static com.skatehub.board.GearCatalogDraft.*;
import static com.skatehub.board.GearUpdateDtos.*;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class GearUpdateService {
    private static final Set<String> KINDS = Set.of("NEW_MODEL", "CORRECTION", "PRICE_UPDATE");
    private static final Set<String> STATES = Set.of("PENDING", "APPROVED", "REJECTED");
    private static final ZoneId LOCAL = ZoneId.of("Asia/Shanghai");
    private static final int MAX_FEED_DRAFT_BYTES = 48 * 1024;
    private final GearUpdateProposalRepository proposals;
    private final SkateEquipmentRepository equipments;
    private final BoardCatalogService catalog;
    private final BoardDatasetValidator json;
    private final BoardCalculationService calculation;
    private final GearCatalogDraft draftBuilder;
    private final AdminAuditLogService audit;
    private Clock clock = Clock.systemUTC();

    @org.springframework.beans.factory.annotation.Autowired(required = false)
    public void updateClock(Clock value) { this.clock = value; }

    @Transactional
    public Proposal submit(Long rider, JsonNode body) {
        return submitManual(rider, body, "RIDER");
    }

    @Transactional
    public Proposal submitAdmin(Long admin, JsonNode body) {
        return submitManual(admin, body, "ADMIN");
    }

    private Proposal submitManual(Long rider, JsonNode body, String origin) {
        only(body, "kind targetProductKey targetEquipmentId title details sourceUrl observedDate");
        requireActor(rider);
        String kind = kind(text(body, "kind"));
        String product = key(body, "targetProductKey");
        Long equipment = numeric(body.get("targetEquipmentId"));
        if (body.hasNonNull("targetEquipmentId") && equipment == null) bad("装备资料编号无效");
        if (!"NEW_MODEL".equals(kind) && product == null && equipment == null) bad("请从对应装备页面提交更正或价格");
        if (equipment != null && equipments.findByEquipmentIdAndStatus(equipment, "1").isEmpty())
            throw new BoardRequestException(404, "未找到此装备资料");
        if (product != null) {
            JsonNode row = find(catalog.calculationCatalog(), "products", product);
            if (row == null || !row.path("active").asBoolean()) throw new BoardRequestException(404, "未找到此型号");
            if (equipment != null && row.hasNonNull("legacyEquipmentId") && !equipment.equals(numeric(row.get("legacyEquipmentId"))))
                bad("装备资料和型号不相符");
        }
        String title = present(body, null, "title", 120, true);
        String details = present(body, null, "details", 3000, true);
        String url = sourceUrl(present(body, null, "sourceUrl", 1024, true));
        LocalDate observed = date(text(body, "observedDate"));
        ObjectNode identity = json.object().put("origin", origin).put("rider", rider).put("kind", kind)
                .put("product", product).put("equipment", equipment).put("title", title).put("details", details)
                .put("source", url).put("observed", observed.toString());
        String digest = json.hash(identity);
        var replay = proposals.findByDedupeKey(digest);
        if (replay.isPresent()) return proposal(replay.get());
        if ("RIDER".equals(origin) && proposals.countByContributorIdAndOriginAndStatus(rider, "RIDER", "PENDING") >= 20)
            throw new BoardRequestException(429, "你已有较多线索在等待审核，请等部分处理后再提交");
        return insert(digest, origin, kind, rider, null, null, product, equipment, title, details, url, observed, null);
    }

    /** Called only by configured server-side source ingestion. It never publishes and is idempotent by source revision. */
    @Transactional
    public Proposal submitOfficialCandidate(String feedKey, String externalKey, String kind, String targetProductKey,
                                            String title, String details, String sourceUrl, LocalDate observedDate,
                                            JsonNode draftDataset) {
        String feed = clean(feedKey, 120, "采集源编号");
        if (!stableKey(feed)) bad("采集源编号无效");
        String revision = clean(externalKey, 200, "采集记录版本");
        if (targetProductKey != null && !stableKey(targetProductKey)) bad("采集候选产品编号无效");
        String digest = json.hash(json.object().put("origin", "OFFICIAL").put("feed", feed).put("revision", revision));
        var replay = proposals.findByDedupeKey(digest);
        if (replay.isPresent()) return proposal(replay.get());
        String draft = null;
        if (draftDataset != null && !draftDataset.isNull()) {
            if (!draftDataset.isObject()) bad("采集候选资料格式错误");
            draft = json.canonical(draftDataset);
            if (draft.getBytes(StandardCharsets.UTF_8).length > MAX_FEED_DRAFT_BYTES) bad("采集候选资料过大");
        }
        return insert(digest, "OFFICIAL", kind(kind), null, feed, revision, targetProductKey, null,
                clean(title, 120, "标题"), clean(details, 3000, "说明"), sourceUrl(sourceUrl),
                validateDate(observedDate), draft);
    }

    private Proposal insert(String digest, String origin, String kind, Long rider, String feed, String external,
                            String product, Long equipment, String title, String details, String url, LocalDate observed, String draft) {
        proposals.insertPending(digest, origin, kind, rider, feed, external, product, equipment, title, details, url, observed, draft, clock.instant());
        return proposal(proposals.findByDedupeKey(digest).orElseThrow(() -> new IllegalStateException("装备线索未保存")));
    }

    public PageResult<Proposal> own(Long rider, int page, int size) {
        requireActor(rider);
        var rows = proposals.findByContributorIdAndOrigin(rider, "RIDER", page(page, size));
        return new PageResult<>(rows.getTotalElements(), rows.stream().map(GearUpdateService::proposal).toList());
    }

    public PageResult<AdminProposal> queue(String status, int page, int size) {
        if (status != null && !STATES.contains(status)) bad("审核状态无效");
        var rows = status == null ? proposals.findAll(page(page, size)) : proposals.findByStatus(status, page(page, size));
        return new PageResult<>(rows.getTotalElements(), rows.stream().map(GearUpdateService::admin).toList());
    }

    public ArrayNode targets(String query) {
        String term = clean(query, 100, "品牌或型号").toLowerCase(Locale.ROOT);
        ArrayNode result = json.array();
        for (JsonNode row : catalog.calculationCatalog().path("products")) {
            if (!row.path("active").asBoolean()) continue;
            String label = text(row, "brand") + " " + text(row, "model") + " " + text(row, "key");
            if (!label.toLowerCase(Locale.ROOT).contains(term)) continue;
            result.add(json.object().put("key", text(row, "key")).put("brand", text(row, "brand"))
                    .put("model", text(row, "model")).put("category", text(row, "category")));
            if (result.size() == 12) break;
        }
        return result;
    }

    public Detail detail(Long id, String productKey) {
        GearUpdateProposal update = get(id, false);
        if (productKey != null && !stableKey(productKey)) bad("产品编号无效");
        if (productKey != null && update.getTargetProductKey() != null && !productKey.equals(update.getTargetProductKey()))
            bad("不能改用另一型号审核这条线索");
        String effectiveKey = productKey == null ? update.getTargetProductKey() : productKey;
        ObjectNode data = catalog.calculationCatalog();
        JsonNode product = find(data, "products", effectiveKey);
        ObjectNode current = json.object();
        current.set("product", product == null ? NullNode.getInstance() : product);
        current.set("variants", matching(data, "variants", "productKey", effectiveKey));
        current.set("quotes", matching(data, "quotes", "sourceProductKey", effectiveKey));
        Long equipmentId = update.getTargetEquipmentId() == null && product != null
                ? numeric(product.get("legacyEquipmentId")) : update.getTargetEquipmentId();
        current.set("knowledge", equipmentId == null ? NullNode.getInstance()
                : equipments.findById(equipmentId).map(this::equipmentView).<JsonNode>map(n -> n).orElse(NullNode.getInstance()));
        return new Detail(admin(update), current,
                update.getDraftDataset() == null ? null : json.parse(update.getDraftDataset()),
                update.getPublishedChanges() == null ? null : json.parse(update.getPublishedChanges()));
    }

    public Preview preview(Long id, JsonNode body) {
        only(body, "changes trialBudgetCents");
        GearUpdateProposal update = get(id, false);
        pending(update);
        ObjectNode data = catalog.calculationCatalog();
        Prepared prepared = prepare(update, body.path("changes"), data, false);
        JsonNode trial = null;
        if (body.hasNonNull("trialBudgetCents") && prepared.report().valid()) {
            long budget = boundedInteger(body.get("trialBudgetCents"), 1, 1_000_000_000, "试算预算须为整数分");
            ObjectNode input = json.object().put("budgetCents", budget).put("purpose", "BALANCED")
                    .put("preference", "UNSURE").put("recommendationType", "BOTH");
            ObjectNode modified = overlay(data, prepared.catalogDraft().dataset());
            trial = calculation.publicView(calculation.recommend(calculation.demand(input), modified));
        }
        return new Preview(prepared.report().valid() ? prepared.token() : null, prepared.changes(),
                prepared.report().errors(), prepared.report().gaps(), trial, prepared.catalogDraft().quoteUse());
    }

    @Transactional
    public AdminProposal review(Long id, Long reviewer, JsonNode body) {
        only(body, "decision note previewToken changes");
        requireActor(reviewer);
        String action = text(body, "decision");
        if (!"REJECT".equals(action) && !"APPROVE".equals(action)) bad("请选择通过发布或不采纳");
        String note = present(body, null, "note", 500, "REJECT".equals(action));
        GearUpdateProposal update = get(id, true);
        pending(update);
        if ("APPROVE".equals(action)) {
            String expected = present(body, null, "previewToken", 64, true);
            if (!expected.matches("[0-9a-f]{64}")) bad("请先核对变更预览");
            ObjectNode catalogData = catalog.lockedCalculationCatalog();
            Prepared prepared = prepare(update, body.path("changes"), catalogData, true);
            if (!prepared.report().valid() || !expected.equals(prepared.token()))
                throw new BoardRequestException(409, "预览已失效。资料或价格状态发生变化，请重新预览");
            Long equipmentId = prepared.knowledge() == null ? update.getTargetEquipmentId()
                    : saveEquipment(prepared.existingEquipment(), prepared.knowledge()).getEquipmentId();
            ObjectNode dataset = prepared.catalogDraft().dataset();
            if (prepared.knowledge() != null && prepared.existingEquipment() == null
                    && body.path("changes").path("product").path("linkKnowledge").asBoolean())
                dataset = draftBuilder.build(update, body.path("changes"), catalogData, prepared.now(), equipmentId, false).dataset();
            String catalogVersion = catalogData.path("catalogVersion").asText();
            if (writesCatalog(dataset)) {
                var write = catalog.writeDataset(dataset, catalogVersion, reviewer, "GEAR_REVIEW_APPROVE");
                if (write.errorCode() != null) throw new BoardRequestException(409, "正式目录校验失败，未应用审核结果");
                catalogVersion = write.catalogVersion();
            }
            update.setPublishedCatalogVersion(catalogVersion);
            update.setPublishedEquipmentId(equipmentId);
            ObjectNode evidence = json.object().put("reviewToken", expected).put("sourceUrl", update.getSourceUrl())
                    .put("observedDate", update.getObservedDate().toString()).put("productKey", prepared.catalogDraft().productKey());
            evidence.set("catalogDelta", dataset);
            if (prepared.knowledge() != null) evidence.set("knowledge", prepared.knowledge());
            update.setPublishedChanges(json.canonical(evidence));
            audit.record(reviewer, "GEAR_UPDATE", id, "APPROVE", "SUCCESS", "catalog=" + catalogVersion);
        } else {
            audit.record(reviewer, "GEAR_UPDATE", id, "REJECT", "SUCCESS");
        }
        update.setStatus("APPROVE".equals(action) ? "APPROVED" : "REJECTED");
        update.setReviewedAt(clock.instant());
        update.setReviewerId(reviewer);
        update.setReviewNote(note);
        return admin(proposals.saveAndFlush(update));
    }

    private record Prepared(GearCatalogDraft.Result catalogDraft, SkateEquipment existingEquipment, ObjectNode knowledge,
                            List<Change> changes, BoardDtos.ValidationReport report, String token, Instant now) {}

    private Prepared prepare(GearUpdateProposal update, JsonNode edits, ObjectNode catalogData, boolean lock) {
        only(edits, "productKey product variant quote knowledge");
        for (String group : List.of("knowledge", "product", "variant", "quote"))
            if (edits.has(group) && !edits.path(group).isObject()) bad("审核字段必须为对象：" + group);
        Long target = update.getTargetEquipmentId();
        String productKey = update.getTargetProductKey() != null ? update.getTargetProductKey() : text(edits, "productKey");
        JsonNode targetProduct = find(catalogData, "products", productKey);
        if (target == null && targetProduct != null) target = numeric(targetProduct.get("legacyEquipmentId"));
        SkateEquipment old = target == null ? null
                : (lock ? equipments.lockByEquipmentId(target) : equipments.findById(target)).orElse(null);
        if (target != null && (old == null || !"1".equals(old.getStatus())))
            throw new BoardRequestException(409, "原装备资料已不可用，请先核对来源和装备编号");
        ObjectNode before = old == null ? null : equipmentView(old);
        ObjectNode knowledge = edits.has("knowledge") ? editKnowledge(update, edits.path("knowledge"), before) : null;
        Instant now = clock.instant();
        GearCatalogDraft.Result draft = draftBuilder.build(update, edits, catalogData, now, target, knowledge != null && old == null);
        boolean catalogChanges = writesCatalog(draft.dataset());
        if (!catalogChanges && knowledge == null) bad("请先填写要发布的资料变更");
        BoardDtos.ValidationReport report = catalogChanges ? json.validate(draft.dataset(), catalogData)
                : new BoardDtos.ValidationReport(true, List.of(), json.array(), catalogData.path("catalogVersion").asText());
        List<Change> changes = new ArrayList<>();
        for (String group : GROUPS) for (JsonNode item : draft.dataset().path(group)) {
            String key = text(item, "key");
            diff(changes, group + "." + key, find(catalogData, group, key), item);
        }
        if (knowledge != null) diff(changes, "knowledge", before, knowledge);
        if (knowledge != null && old == null && edits.path("product").path("linkKnowledge").asBoolean())
            changes.add(new Change("knowledgeLink", NullNode.getInstance(), TextNode.valueOf("发布时关联新装备资料")));
        if (changes.isEmpty()) bad("没有可发布的差异");
        ObjectNode token = json.object().put("proposalId", update.getId())
                .put("catalogVersion", catalogData.path("catalogVersion").asText());
        token.set("beforeKnowledge", before == null ? NullNode.getInstance() : before);
        token.set("knowledge", knowledge == null ? NullNode.getInstance() : knowledge);
        token.set("catalogDelta", draft.dataset());
        token.set("edits", edits);
        return new Prepared(draft, old, knowledge, List.copyOf(changes), report, json.hash(token), now);
    }

    private ObjectNode editKnowledge(GearUpdateProposal update, JsonNode edits, ObjectNode before) {
        only(edits, "equipmentName category brand suitableLevel description specParams");
        if ("PRICE_UPDATE".equals(update.getKind())) bad("装备知识条目不单独存报价，请选择具体型号和规格");
        if (before == null && !"NEW_MODEL".equals(update.getKind())) bad("请先选择需要更正的已有装备资料");
        String name = present(edits, before, "equipmentName", 120, true);
        String category = present(edits, before, "category", 30, true);
        if (before == null && equipments.existsByEquipmentNameIgnoreCaseAndCategoryIgnoreCase(name, category))
            bad("已有同名装备资料，请更正原记录");
        ObjectNode next = before == null ? json.object() : before.deepCopy();
        next.put("equipmentName", name).put("category", category)
                .put("brand", present(edits, before, "brand", 60, false))
                .put("suitableLevel", present(edits, before, "suitableLevel", 40, false))
                .put("description", present(edits, before, "description", 4000, true))
                .put("specParams", present(edits, before, "specParams", 4000, false))
                .put("referenceUrl", update.getSourceUrl()).put("referenceObservedDate", update.getObservedDate().toString());
        return next;
    }

    private SkateEquipment saveEquipment(SkateEquipment old, JsonNode edits) {
        SkateEquipment equipment = old == null ? new SkateEquipment() : old;
        equipment.setEquipmentName(text(edits, "equipmentName"));
        equipment.setCategory(text(edits, "category"));
        equipment.setBrand(text(edits, "brand"));
        equipment.setSuitableLevel(text(edits, "suitableLevel"));
        equipment.setDescription(text(edits, "description"));
        equipment.setSpecParams(text(edits, "specParams"));
        equipment.setReferenceUrl(text(edits, "referenceUrl"));
        equipment.setReferenceObservedDate(LocalDate.parse(text(edits, "referenceObservedDate")));
        return equipments.saveAndFlush(equipment);
    }

    private ObjectNode equipmentView(SkateEquipment item) {
        return json.object().put("equipmentId", item.getEquipmentId()).put("equipmentName", item.getEquipmentName())
                .put("category", item.getCategory()).put("brand", item.getBrand()).put("suitableLevel", item.getSuitableLevel())
                .put("description", item.getDescription()).put("specParams", item.getSpecParams())
                .put("referenceUrl", item.getReferenceUrl()).put("referenceObservedDate",
                        item.getReferenceObservedDate() == null ? null : item.getReferenceObservedDate().toString());
    }

    private ArrayNode matching(JsonNode data, String group, String field, String key) {
        ArrayNode list = json.array();
        if (key != null) for (JsonNode row : data.path(group)) if (key.equals(text(row, field))) list.add(row);
        return list;
    }

    private ObjectNode overlay(ObjectNode current, JsonNode delta) {
        if (!writesCatalog(delta)) return current;
        ObjectNode result = current.deepCopy().put("catalogVersion", json.hash(delta));
        for (String group : GROUPS) {
            Map<String, JsonNode> merged = new TreeMap<>();
            for (JsonNode row : current.path(group)) merged.put(text(row, "key"), row);
            for (JsonNode row : delta.path(group)) merged.put(text(row, "key"), row);
            result.set(group, json.array().addAll(merged.values()));
        }
        return result;
    }

    private void diff(List<Change> changes, String prefix, JsonNode before, JsonNode after) {
        Set<String> keys = new TreeSet<>();
        after.fieldNames().forEachRemaining(keys::add);
        for (String field : keys) {
            if ("version".equals(field)) continue;
            JsonNode a = before == null ? NullNode.getInstance() : before.path(field), b = after.path(field);
            if (a.isMissingNode()) a = NullNode.getInstance();
            if (!json.canonical(a).equals(json.canonical(b))) changes.add(new Change(prefix + "." + field, a, b));
        }
    }

    private static boolean writesCatalog(JsonNode delta) {
        return GROUPS.stream().anyMatch(group -> !delta.path(group).isEmpty());
    }

    private GearUpdateProposal get(Long id, boolean lock) {
        if (id == null || id < 1) bad("线索编号无效");
        return (lock ? proposals.lockById(id) : proposals.findById(id))
                .orElseThrow(() -> new BoardRequestException(404, "未找到装备更新线索"));
    }
    private static void pending(GearUpdateProposal row) {
        if (!"PENDING".equals(row.getStatus())) throw new BoardRequestException(409, "这条线索已经处理");
    }
    private static void requireActor(Long user) {
        if (user == null || user < 1) throw new BoardRequestException(401, "请先登录");
    }
    private static Pageable page(int page, int size) {
        if (page < 1 || page > 10000 || size < 1 || size > 50) bad("分页参数无效");
        return PageRequest.of(page - 1, size, Sort.by(Sort.Direction.DESC, "createdAt", "id"));
    }
    private static Proposal proposal(GearUpdateProposal row) {
        return new Proposal(row.getId(), row.getStatus(), row.getKind(), row.getTargetProductKey(), row.getTargetEquipmentId(),
                row.getTitle(), row.getDetails(), row.getSourceUrl(), row.getObservedDate(), row.getCreatedAt(), row.getReviewedAt(),
                row.getReviewNote(), row.getPublishedCatalogVersion(), row.getPublishedEquipmentId());
    }
    private static AdminProposal admin(GearUpdateProposal row) {
        return new AdminProposal(proposal(row), row.getOrigin(), row.getContributorId(), row.getFeedKey(), row.getReviewerId());
    }
    private String kind(String value) {
        if (value == null || !KINDS.contains(value)) bad("请选择新增装备、资料更正或价格更新");
        return value;
    }
    private LocalDate date(String value) {
        try { return validateDate(LocalDate.parse(value)); }
        catch (DateTimeException | NullPointerException ex) { throw new BoardRequestException(400, "请填写正确的资料采集日期"); }
    }
    private LocalDate validateDate(LocalDate value) {
        if (value == null || value.isBefore(LocalDate.of(1990, 1, 1)) || value.isAfter(LocalDate.now(clock.withZone(LOCAL))))
            bad("资料日期须为已发生的日期");
        return value;
    }
    private static String clean(String text, int max, String label) {
        if (text == null || text.isBlank() || text.strip().length() > max) bad(label + "为空或过长");
        return text.strip();
    }
    private static String sourceUrl(String raw) {
        String value = clean(raw, 1024, "来源网址");
        try {
            URI uri = URI.create(value);
            String host = uri.getHost();
            if (!List.of("http", "https").contains(uri.getScheme()) || uri.getRawUserInfo() != null || host == null
                    || !host.matches("(?i)[a-z0-9.-]+\\.[a-z][a-z0-9-]+"))
                throw new IllegalArgumentException();
            return uri.normalize().toASCIIString();
        } catch (IllegalArgumentException ex) {
            throw new BoardRequestException(400, "请填写可公开访问的完整品牌或店铺资料链接");
        }
    }
}
