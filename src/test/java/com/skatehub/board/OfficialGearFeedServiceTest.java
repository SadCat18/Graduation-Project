package com.skatehub.board;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class OfficialGearFeedServiceTest {
    private final GearUpdateService queue = mock(GearUpdateService.class);
    private final OfficialGearFeedProperties settings = new OfficialGearFeedProperties();
    private final OfficialGearFeedService job = new OfficialGearFeedService(settings, queue, new ObjectMapper());
    private final LocalDate checked = LocalDate.of(2026, 12, 17);
    private final URI source = URI.create("https://brand.example/catalog");
    private final OfficialGearFeedProperties.Feed feed = new OfficialGearFeedProperties.Feed();

    OfficialGearFeedServiceTest() {
        feed.setKey("brand-1"); feed.setAllowedHost("brand.example"); feed.setUrl(source.toString());
        settings.setFeeds(List.of(feed));
    }

    @Test void disabledNeverFetchesOrSubmits() {
        job.runScheduled();
        assertEquals(List.of(), job.status().get("lastRun"));
        verifyNoInteractions(queue);
    }

    @Test void misconfiguredEndpointIsReportedWithoutWritingQueue() {
        settings.setEnabled(true);
        feed.setUrl("https://different.example/catalog");
        job.runScheduled();
        var run = (List<?>) job.status().get("lastRun");
        assertEquals(1, run.size());
        assertFalse(((OfficialGearFeedService.FeedStatus) run.get(0)).ok());
        verifyNoInteractions(queue);
    }

    @Test void catalogRequiresExplicitSourceDateAndUniqueIdAndRejectsUntrustedLinks() throws Exception {
        String item = """
            {"id":"sku10","kind":"PRICE_UPDATE","title":"测试型号",
             "details":"原始报价资料，仅供审核","sourceUrl":"https://brand.example/sku10","observedDate":"2026-12-17"}
            """;
        var candidates = job.parse(feed, bytes(feedItems(item)), source, checked);
        assertEquals(1, candidates.size());
        assertEquals("PRICE_UPDATE", candidates.get(0).kind());
        assertEquals(candidates, job.parse(feed, bytes(feedItems(item)), source, checked));
        assertThrows(IllegalArgumentException.class, () -> job.parse(feed, bytes(feedItems(item + "," + item)), source, checked));
        assertThrows(IllegalArgumentException.class, () -> job.parse(feed, bytes(feedItems(item.replace("12-17", "12-18"))), source, checked));
        assertThrows(IllegalArgumentException.class, () -> job.parse(feed, bytes(feedItems(item.replace("brand.example", "surprise.example"))), source, checked));
        verifyNoInteractions(queue);
    }

    @Test void productEvidenceNeedsAnUnambiguousModelAndNeverImportsPagePrice() throws Exception {
        feed.setFormat(OfficialGearFeedProperties.Format.PRODUCT_JSON_LD);
        String product = """
            <script type="application/ld+json">
            {"@graph":[{"@type":"BreadcrumbList"},{"@type":["Thing","Product"],"sku":"sku1","name":"Sample Truck",
              "size":"149","brand":{"name":"Test Brand"},"offers":{"price":"911.99","priceCurrency":"USD"}}]}
            </script>
            """;
        var entry = job.parse(feed, bytes(product), source, checked).get(0);
        assertTrue(entry.details().contains("149"));
        assertFalse(entry.details().contains("911.99"));
        assertEquals(checked, entry.observedDate());
        assertEquals(entry.externalKey(), job.parse(feed, bytes(product), source, checked.plusDays(1)).get(0).externalKey());
        assertNotEquals(entry.externalKey(), job.parse(feed, bytes(product.replace("149","159")), source, checked).get(0).externalKey());
        assertThrows(IllegalArgumentException.class, () -> job.parse(feed, bytes(product.replace("\"sku\":\"sku1\",","")), source, checked));
        assertThrows(IllegalArgumentException.class, () -> job.parse(feed, bytes(product + product), source, checked));
    }

    @Test void dailyRunReadsConfiguredSourceAndOnlyQueuesVerifiedCandidates() throws Exception {
        settings.setEnabled(true);
        String item = """
            {"id":"sku83","kind":"NEW_MODEL","title":"型号测试",
             "details":"独立来源规格证据","sourceUrl":"https://brand.example/sku83","observedDate":"2026-12-17"}
            """;
        var data = bytes(feedItems(item));
        var fixed = Clock.fixed(Instant.parse("2026-12-17T09:00:00Z"), ZoneOffset.UTC);
        var scheduled = new OfficialGearFeedService(settings, queue, new ObjectMapper(), fixed, (uri, html) -> {
            assertEquals(source, uri); assertFalse(html); return data;
        });
        var candidate = scheduled.parse(feed, data, source, checked).get(0);
        scheduled.runScheduled();
        scheduled.runScheduled();
        verify(queue, times(2)).submitOfficialCandidate("brand-1", candidate.externalKey(), "NEW_MODEL", null,
                "型号测试", "独立来源规格证据", "https://brand.example/sku83", checked, null);
        verifyNoMoreInteractions(queue);
        var run = (List<?>) scheduled.status().get("lastRun");
        assertTrue(((OfficialGearFeedService.FeedStatus) run.get(0)).ok());
    }

    @Test void malformedSecondRowRejectsWholeFeedBeforeAnyQueueWrites() {
        settings.setEnabled(true);
        String first = """
            {"id":"sku83","kind":"NEW_MODEL","title":"型号测试",
             "details":"独立来源规格证据","sourceUrl":"https://brand.example/sku83","observedDate":"2026-12-17"}
            """;
        var fixed = Clock.fixed(Instant.parse("2026-12-17T09:00:00Z"), ZoneOffset.UTC);
        var scheduled = new OfficialGearFeedService(settings, queue, new ObjectMapper(), fixed,
                (uri, html) -> bytes(feedItems(first + ",{\"id\":\"sku84\"}")));
        scheduled.runScheduled();
        var run = (List<?>) scheduled.status().get("lastRun");
        assertFalse(((OfficialGearFeedService.FeedStatus) run.get(0)).ok());
        assertEquals(0, ((OfficialGearFeedService.FeedStatus) run.get(0)).candidatesProcessed());
        verifyNoInteractions(queue);
    }

    @Test void urlIsPinnedToConfiguredHttpsOriginShape() {
        for (String bad : List.of("http://brand.example/a", "https://other.example/a", "https://brand.example:444/a",
                "https://user@brand.example/a", "https://brand.example.example/a", "https://brand.example/a#fragment")) {
            assertThrows(IllegalArgumentException.class, () -> OfficialGearFeedService.sourceUri(bad, "brand.example"));
        }
        assertThrows(IllegalArgumentException.class, () -> OfficialGearFeedService.sourceUri("https://127.0.0.1/a", "127.0.0.1"));
        assertEquals(source, OfficialGearFeedService.sourceUri(source.toString(), "brand.example"));
    }

    private String feedItems(String items) { return "{\"items\":[" + items + "]}"; }
    private byte[] bytes(String text) { return text.getBytes(StandardCharsets.UTF_8); }
}
