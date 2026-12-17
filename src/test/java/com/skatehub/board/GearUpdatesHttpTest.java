package com.skatehub.board;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.skatehub.SkateHubApplication;
import com.skatehub.dao.AdminRepository;
import com.skatehub.dao.SkateEquipmentRepository;
import com.skatehub.dao.UserRepository;
import com.skatehub.pojo.Admin;
import com.skatehub.pojo.User;
import com.skatehub.pojo.skate.SkateEquipment;
import com.skatehub.util.JwtTokenService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** Local Spring MVC security and H2/MySQL-mode Flyway integration, without any retailer access. */
@SpringBootTest(classes = SkateHubApplication.class, properties = {
        "spring.config.location=classpath:t07-http.properties",
        "spring.datasource.url=jdbc:h2:mem:gear-updates-test;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE"})
@AutoConfigureMockMvc
@Import(BoardT07HttpIntegrationTest.T07Bootstrap.class)
class GearUpdatesHttpTest {
    private static final String RIDER = "/api/user/gear-updates", ADMIN = "/api/admin/gear-updates";
    private static final String SOURCE = "https://example.com/official-deck-spec";
    private static final Instant NOW = Instant.parse("2026-12-17T04:00:00Z");
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper mapper;
    @Autowired BoardDatasetValidator json;
    @Autowired BoardCatalogService catalog;
    @Autowired BoardCalculationService calculation;
    @Autowired BoardPlanService plans;
    @Autowired GearUpdateService updates;
    @Autowired SkateEquipmentRepository equipments;
    @Autowired JwtTokenService tokens;
    @Autowired UserRepository users;
    @Autowired AdminRepository admins;
    private String riderToken, otherToken, adminToken;
    private Long riderId;
    private String key;

    @BeforeEach void initialize() {
        Clock clock = Clock.fixed(NOW, ZoneOffset.UTC);
        updates.updateClock(clock);
        calculation.calculationClock(clock);
        catalog.calculationClock(clock);
        key = "gear-" + UUID.randomUUID().toString().substring(0, 8);
        User rider = user("r-" + key), other = user("o-" + key);
        riderId = rider.getUserId();
        riderToken = tokens.createToken(riderId, "USER", rider.getUsername(), rider.getTokenVersion());
        otherToken = tokens.createToken(other.getUserId(), "USER", other.getUsername(), other.getTokenVersion());
        Admin admin = new Admin(); admin.setAccount("a-" + key); admin.setPassword("test-password-only"); admin.setRole("1");
        admin = admins.saveAndFlush(admin);
        adminToken = tokens.createToken(admin.getAdminId(), "ADMIN", admin.getAccount());
    }

    @Test void riderDoesNotSeeAnAdminSubmissionWithTheSameNumericAccountId() throws Exception {
        var internal = updates.submitAdmin(riderId, submission("NEW_MODEL").put("title", "Private admin draft " + key));
        var own = data(send(RIDER, riderToken, submission("NEW_MODEL"))).path("id").asLong();
        mvc.perform(get(RIDER).header("Authorization", "Bearer " + riderToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(1))
                .andExpect(jsonPath("$.data.list[0].id").value(own));
        assertThat(internal.id()).isNotEqualTo(own);
        mvc.perform(get(RIDER).header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.total").value(0));
        mvc.perform(get("/api/user/training-guidance/current").header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk()).andExpect(jsonPath("$.code").value(200));
        mvc.perform(get("/api/user/training-plans/current").header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk()).andExpect(jsonPath("$.code").value(200));
        long adminMemberProposal = data(send(RIDER, adminToken,
                submission("NEW_MODEL").put("title", "Admin member draft " + key))).path("id").asLong();
        mvc.perform(get(RIDER).header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.total").value(1))
                .andExpect(jsonPath("$.data.list[0].id").value(adminMemberProposal));
        mvc.perform(get(RIDER).header("Authorization", "Bearer " + riderToken))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.total").value(1))
                .andExpect(jsonPath("$.data.list[0].id").value(own));
    }

    @Test void pendingAndRejectedChangesNeverReachPublicKnowledge() throws Exception {
        SkateEquipment original = equipment();
        ObjectNode request = submission("CORRECTION").put("targetEquipmentId", original.getEquipmentId());
        JsonNode submitted = data(send(RIDER, riderToken, request));
        long id = submitted.path("id").asLong();
        assertThat(submitted.path("status").asText()).isEqualTo("PENDING");
        assertThat(data(send(RIDER, riderToken, request)).path("id").asLong()).isEqualTo(id);
        mvc.perform(get(RIDER).header("Authorization", "Bearer " + otherToken))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.total").value(0));
        mvc.perform(get(ADMIN + "/" + id).header("Authorization", "Bearer " + riderToken)).andExpect(status().isForbidden());
        mvc.perform(get(ADMIN + "/" + id)).andExpect(status().isUnauthorized());
        send(ADMIN + "/" + id + "/review", riderToken, json.object().put("decision", "APPROVE")).andExpect(status().isForbidden());
        ObjectNode changes = json.object().set("knowledge", json.object().put("description", "审核前不得公开的新内容"));
        JsonNode preview = preview(id, changes);
        assertThat(preview.path("token").asText()).hasSize(64);
        mvc.perform(get("/api/skate/equipments/" + original.getEquipmentId()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.equipment.description").value("原有知识"));
        data(send(ADMIN + "/" + id + "/review", adminToken, json.object().put("decision", "REJECT").put("note", "无法复核")));
        assertThat(equipments.findById(original.getEquipmentId()).orElseThrow().getDescription()).isEqualTo("原有知识");
        mvc.perform(get(RIDER).header("Authorization", "Bearer " + riderToken))
                .andExpect(jsonPath("$.data.list[0].status").value("REJECTED"));
        review(id, preview.path("token").asText(), changes).andExpect(status().isConflict());
    }

    @Test void correctsExplicitKnowledgeWithSourceAndRejectsStalePreview() throws Exception {
        SkateEquipment original = equipment();
        long id = data(send(RIDER, riderToken, submission("CORRECTION").put("targetEquipmentId", original.getEquipmentId()))).path("id").asLong();
        ObjectNode changes = json.object().set("knowledge", json.object().put("description", "核实后的技术说明"));
        JsonNode before = preview(id, changes);
        assertThat(before.path("changes").toString()).contains("核实后的技术说明", "原有知识");
        original.setDescription("第二位管理员已经修改"); equipments.saveAndFlush(original);
        review(id, before.path("token").asText(), changes).andExpect(status().isConflict());
        assertThat(equipments.findById(original.getEquipmentId()).orElseThrow().getDescription()).isEqualTo("第二位管理员已经修改");
        JsonNode fresh = preview(id, changes);
        assertThat(fresh.path("token").asText()).isNotEqualTo(before.path("token").asText());
        review(id, fresh.path("token").asText(), changes).andExpect(status().isOk());
        mvc.perform(get("/api/skate/equipments/" + original.getEquipmentId())).andExpect(status().isOk())
                .andExpect(jsonPath("$.data.equipment.description").value("核实后的技术说明"))
                .andExpect(jsonPath("$.data.equipment.referenceUrl").value(SOURCE))
                .andExpect(jsonPath("$.data.equipment.referenceObservedDate").value("2026-12-17"))
                .andExpect(jsonPath("$.data.equipment.priceRange").value("80-100"));
    }

    @Test void newModelAndLinkedKnowledgePublishAtomicallyAndOldPlansStayImmutable() throws Exception {
        long id = data(send(ADMIN, adminToken, submission("NEW_MODEL"))).path("id").asLong();
        ObjectNode changes = newProduct(true);
        JsonNode preview = preview(id, changes);
        assertThat(preview.path("errors").size()).describedAs(preview.toString()).isZero();
        assertThat(preview.path("quoteUse").asText()).isEqualTo("REFERENCE");
        assertThat(catalog.catalog("COMPLETE", 1, 50).getList().stream().noneMatch(row -> key.equals(row.path("key").asText()))).isTrue();
        JsonNode result = data(review(id, preview.path("token").asText(), changes)).path("proposal");
        long equipmentId = result.path("publishedEquipmentId").asLong();
        assertThat(equipmentId).isPositive();
        assertThat(result.path("status").asText()).isEqualTo("APPROVED");
        JsonNode variant = catalog.variant(key + "-complete");
        assertThat(variant.path("product").path("legacyEquipmentId").asLong()).isEqualTo(equipmentId);
        assertThat(variant.path("displayQuotes").get(0).path("referencePriceEligible").asBoolean()).isTrue();
        assertThat(variant.path("displayQuotes").get(0).path("exactPriceEligible").asBoolean()).isFalse();
        ObjectNode evaluationInput = evaluationInput();
        JsonNode firstEvaluation = calculation.evaluate(evaluationInput);
        assertThat(firstEvaluation.path("totalCents").asLong()).isEqualTo(12900);
        ObjectNode saveInput = evaluationInput.deepCopy().put("name", "已保存选板方案")
                .put("expectedCalculationVersion", firstEvaluation.path("calculationVersion").asText());
        String savedKey = plans.save(riderId, saveInput).path("key").asText();
        long priceId = data(send(RIDER, riderToken, submission("PRICE_UPDATE").put("targetProductKey", key))).path("id").asLong();
        ObjectNode priceChange = json.object().set("quote", quote(14500, "2026-12-30"));
        JsonNode pricePreview = preview(priceId, priceChange);
        review(priceId, pricePreview.path("token").asText(), priceChange).andExpect(status().isOk());
        JsonNode saved = plans.detail(riderId, savedKey);
        assertThat(saved.path("snapshot").path("totalCents").asLong()).isEqualTo(12900);
        assertThat(saved.path("latestEvaluation").path("totalCents").asLong()).isEqualTo(14500);
        review(priceId, pricePreview.path("token").asText(), priceChange).andExpect(status().isConflict());
    }

    @Test void missingExpiryCannotEnterBudgetAndExpiredPriceStaysHistorical() throws Exception {
        long id = data(send(RIDER, riderToken, submission("NEW_MODEL"))).path("id").asLong();
        ObjectNode changes = newProduct(false);
        changes.set("quote", quote(9900, null));
        JsonNode preview = preview(id, changes);
        assertThat(preview.path("quoteUse").asText()).isEqualTo("DISPLAY_ONLY");
        review(id, preview.path("token").asText(), changes).andExpect(status().isOk());
        JsonNode q = catalog.variant(key + "-complete").path("displayQuotes").get(0);
        assertThat(q.path("amountCents").asLong()).isEqualTo(9900);
        assertThat(q.path("referencePriceEligible").asBoolean()).isFalse();
        assertThat(calculation.evaluate(evaluationInput()).path("totalCents").isNull()).isTrue();
        long expired = data(send(ADMIN, adminToken, submission("PRICE_UPDATE").put("targetProductKey", key))).path("id").asLong();
        ObjectNode history = quote(8500, "2026-12-15").put("key", key + "-older-price");
        ObjectNode price = json.object().set("quote", history);
        JsonNode p = preview(expired, price);
        assertThat(p.path("quoteUse").asText()).isEqualTo("DISPLAY_ONLY");
        review(expired, p.path("token").asText(), price).andExpect(status().isOk());
        assertThat(catalog.variant(key + "-complete").path("displayQuotes").findValuesAsText("referenceTemporalStatus")).contains("EXPIRED");
    }

    @Test void rejectsUntrustworthyUrlAndCrossModelRewriteAndChecksOfficialDedupe() throws Exception {
        for (String invalid : new String[]{"javascript:alert(1)", "https://brand.example@other.example/model", "https://127.0.0.1/secret"})
            send(RIDER, riderToken, submission("NEW_MODEL").put("sourceUrl", invalid)).andExpect(status().isBadRequest());
        send(RIDER, riderToken, submission("NEW_MODEL").put("status", "APPROVED")).andExpect(status().isBadRequest());
        ObjectNode suggestion = json.object().set("product", json.object().put("key", key).put("brand", "仅内部可见"));
        var first = updates.submitOfficialCandidate("manufacturer", key + ":version-one", "NEW_MODEL", key,
                "公开尺寸表", "采集到新资料", SOURCE, LocalDate.parse("2026-12-16"), suggestion);
        var replay = updates.submitOfficialCandidate("manufacturer", key + ":version-one", "NEW_MODEL", key,
                "次日重试", "同一来源版本", SOURCE, LocalDate.parse("2026-12-17"), suggestion);
        assertThat(replay.id()).isEqualTo(first.id());
        assertThat(replay.observedDate()).isEqualTo(first.observedDate());
        assertThat(catalog.catalog("COMPLETE", 1, 50).getList().stream().noneMatch(row -> key.equals(row.path("key").asText()))).isTrue();
        mvc.perform(get(ADMIN + "/" + first.id()).header("Authorization", "Bearer " + adminToken))
                .andExpect(status().isOk()).andExpect(jsonPath("$.data.suggestedChanges.product.brand").value("仅内部可见"));
        ObjectNode crossModel = newProduct(false).put("productKey", "unrelated");
        send(ADMIN + "/" + first.id() + "/preview", adminToken, json.object().set("changes", crossModel))
                .andExpect(status().isBadRequest());
    }

    private ObjectNode evaluationInput() {
        ObjectNode request = json.object();
        request.set("demand", json.object().put("purpose", "BALANCED").put("preference", "UNSURE")
                .put("recommendationType", "COMPLETE").put("budgetCents", 30000));
        request.set("selection", json.object().put("kind", "COMPLETE").set("items",
                json.array().add(json.object().put("category", "COMPLETE").put("variantKey", key + "-complete"))));
        return request;
    }

    private ObjectNode newProduct(boolean link) {
        ObjectNode change = json.object();
        change.set("product", json.object().put("key", key).put("brand", "示例品牌").put("model", key)
                .put("category", "COMPLETE").put("description", "产品资料已审核").put("linkKnowledge", link));
        change.set("variant", json.object().put("key", key + "-complete").put("label", "8 英寸")
                .set("specs", json.object().put("deckWidthInch", 8).put("manufacturerComplete", true)));
        change.set("quote", quote(12900, "2026-12-31"));
        if (link) change.set("knowledge", json.object().put("equipmentName", key).put("category", "整板")
                .put("description", "独立发布的装备库资料"));
        return change;
    }

    private ObjectNode quote(long cents, String deadline) {
        ObjectNode q = json.object().put("key", key + "-price").put("variantKey", key + "-complete")
                .put("amountCents", cents).put("packageQuantity", 1).put("packageUnit", "COMPLETE").put("referenceUse", true);
        if (deadline != null) q.put("promotionEndDate", deadline);
        return q;
    }

    private ObjectNode submission(String kind) {
        return json.object().put("kind", kind).put("title", "装备审核测试 " + key).put("details", "来自公开规格页的证据")
                .put("sourceUrl", SOURCE).put("observedDate", "2026-12-17");
    }
    private JsonNode preview(long id, ObjectNode changes) throws Exception {
        return data(send(ADMIN + "/" + id + "/preview", adminToken, json.object().set("changes", changes)));
    }
    private ResultActions review(long id, String token, ObjectNode changes) throws Exception {
        ObjectNode b = json.object().put("decision", "APPROVE").put("previewToken", token);
        b.set("changes", changes);
        return send(ADMIN + "/" + id + "/review", adminToken, b);
    }
    private ResultActions send(String path, String token, JsonNode body) throws Exception {
        return mvc.perform(post(path).header("Authorization", "Bearer " + token).contentType("application/json").content(body.toString()));
    }
    private JsonNode data(ResultActions action) throws Exception {
        return mapper.readTree(action.andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray()).path("data");
    }
    private User user(String name) {
        User user = new User(); user.setUsername(name); user.setPassword("test-password-only"); user.setStatus("0");
        return users.saveAndFlush(user);
    }
    private SkateEquipment equipment() {
        SkateEquipment item = new SkateEquipment(); item.setEquipmentName(key); item.setCategory("板面");
        item.setBrand("示例"); item.setDescription("原有知识"); item.setPriceRange("80-100");
        return equipments.saveAndFlush(item);
    }
}
