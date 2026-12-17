package com.skatehub.board;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.*;
import com.skatehub.gear.persistence.GearUpdateProposal;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.net.URI;
import java.time.Instant;
import java.time.LocalDate;
import java.util.*;

import static com.skatehub.board.BoardDatasetValidator.*;

/** One reviewed model/spec/price at a time; never accepts a user/feed payload as executable rules. */
@Component
@RequiredArgsConstructor
final class GearCatalogDraft {
    private final BoardDatasetValidator json;

    record Result(ObjectNode dataset, String quoteUse, String productKey) {}

    Result build(GearUpdateProposal update, JsonNode edits, ObjectNode catalog, Instant now, Long knowledgeId, boolean creatingKnowledge) {
        ObjectNode delta = json.object().put("schemaVersion", 1).put("datasetVersion", "gear-review-" + update.getId());
        for (String group : GROUPS) delta.set(group, json.array());
        delta.set("mapping", json.array());
        delta.set("gaps", json.array());
        if (!edits.has("product") && !edits.has("variant") && !edits.has("quote"))
            return new Result(delta, null, null);

        JsonNode p = edits.path("product"), v = edits.path("variant"), q = edits.path("quote");
        String productKey = key(edits, "productKey");
        if (productKey == null) productKey = update.getTargetProductKey();
        if (p.isObject()) {
            String pKey = requiredKey(p, "key");
            if (productKey != null && !productKey.equals(pKey)) bad("产品编号须与审核目标一致");
            productKey = pKey;
        }
        if (productKey == null) bad("请选择要维护的产品编号");
        if (update.getTargetProductKey() != null && !update.getTargetProductKey().equals(productKey))
            bad("不能修改线索所指型号之外的产品");
        if ("PRICE_UPDATE".equals(update.getKind()) && (p.isObject() || v.isObject()))
            bad("价格线索只可新增或修正报价");

        JsonNode oldProduct = find(catalog, "products", productKey);
        if (oldProduct == null && !p.isObject()) bad("找不到产品，请先维护产品资料");
        if ("NEW_MODEL".equals(update.getKind()) && oldProduct != null)
            bad("该产品编号已存在。若是旧款新增规格，请从对应型号提交补充");
        if (oldProduct == null && !"NEW_MODEL".equals(update.getKind())
                && !(update.getTargetEquipmentId() != null && p.path("linkKnowledge").asBoolean()))
            bad("更正已有资料时只能维护原型号，或明确关联原装备资料后补充目录记录");
        if (update.getTargetEquipmentId() != null && oldProduct != null
                && !Objects.equals(update.getTargetEquipmentId(), numeric(oldProduct.get("legacyEquipmentId")))
                && (!p.isObject() || !p.path("linkKnowledge").asBoolean()
                    || oldProduct.hasNonNull("legacyEquipmentId")))
            bad("该目录型号尚未与此装备资料明确关联");

        ObjectNode product = p.isObject() ? product(update, p, oldProduct, productKey, knowledgeId, creatingKnowledge, catalog) : null;
        JsonNode effectiveProduct = product == null ? oldProduct : product;
        if (product != null) delta.withArray("products").add(product);

        ObjectNode variant = null;
        if (v.isObject()) {
            variant = variant(update, v, catalog, effectiveProduct);
            delta.withArray("variants").add(variant);
        }

        String quoteUse = null;
        if (q.isObject()) {
            ObjectNode quote = quote(update, q, catalog, effectiveProduct, variant, now);
            delta.withArray("quotes").add(quote);
            quoteUse = quote.path("active").asBoolean() ? "REFERENCE" : "DISPLAY_ONLY";
        }

        ObjectNode mapping = json.object().put("sourceRecordId", text(effectiveProduct, "sourceRecordId"))
                .put("productKey", productKey).put("sourcePath", "gear-review:" + update.getId())
                .put("sourceRecordSha256", json.hash(delta))
                .put("basis", "Admin reviewed source for a scoped product/variant/quote; original provenance retained");
        var variants = json.array(); if (variant != null) variants.add(text(variant, "key"));
        var quotes = json.array(); if (q.isObject()) quotes.add(text(delta.path("quotes").get(0), "key"));
        mapping.set("variantKeys", variants);
        mapping.set("quoteKeys", quotes);
        mapping.set("ruleKeys", json.array());
        delta.withArray("mapping").add(mapping);
        return new Result(delta, quoteUse, productKey);
    }

    private ObjectNode product(GearUpdateProposal update, JsonNode fields, JsonNode old, String key,
                               Long knowledgeId, boolean creatingKnowledge, JsonNode catalog) {
        only(fields, "key category brand model description linkKnowledge");
        ObjectNode next = old == null ? json.object().put("key", key).put("sourceRecordId", "gear-" + update.getId())
                .put("active", true).put("pricingMode", "REFERENCE").put("imageLicenseStatus", "UNKNOWN")
                .putNull("imageSource").putNull("legacyEquipmentId") : old.deepCopy();
        if (old == null) {
            next.set("suitabilityTags", json.array());
            next.set("levelTags", json.array());
        }
        String category = present(fields, old, "category", 25, true);
        if (!CATEGORIES.contains(category)) bad("请选择正确的装备类别");
        if (old != null && !Objects.equals(category, text(old, "category"))) bad("不能改变已有编号的装备类别");
        String brand = present(fields, old, "brand", 120, true), model = present(fields, old, "model", 255, true);
        String description = present(fields, old, "description", 4000, false);
        if (old == null) for (JsonNode other : catalog.path("products")) {
            if (category.equals(text(other, "category")) && same(brand, text(other, "brand")) && same(model, text(other, "model")))
                bad("已有相同类别、品牌和型号的记录，请更正原记录");
        }
        next.put("category", category).put("brand", brand).put("model", model)
                .put("description", description == null ? "" : description);
        if (fields.has("linkKnowledge")) {
            if (!fields.path("linkKnowledge").isBoolean()) bad("关联装备资料字段错误");
            if (fields.path("linkKnowledge").asBoolean()) {
                if (knowledgeId == null && !creatingKnowledge) bad("没有已选中的装备资料可关联");
                Long prev = numeric(next.get("legacyEquipmentId"));
                if (knowledgeId != null) {
                    if (prev != null && !prev.equals(knowledgeId)) bad("不能重新指向另一条已关联的装备资料");
                    for (JsonNode other : catalog.path("products"))
                        if (!key.equals(text(other, "key")) && Objects.equals(knowledgeId, numeric(other.get("legacyEquipmentId"))))
                            bad("该装备资料已与另一型号关联");
                    next.put("legacyEquipmentId", knowledgeId);
                }
            }
        }
        if (old != null && old.path("active").asBoolean() && !reference(old))
            bad("精确模式产品需在选板专业维护中核实证据，不能按参考资料覆盖");
        evidence(next, update);
        return next.put("version", revision(old));
    }

    private ObjectNode variant(GearUpdateProposal update, JsonNode fields, JsonNode catalog, JsonNode product) {
        only(fields, "key label specs");
        String key = requiredKey(fields, "key"), productKey = text(product, "key");
        JsonNode old = find(catalog, "variants", key);
        if (old != null && !Objects.equals(productKey, text(old, "productKey"))) bad("规格编号属于另一款装备");
        if (old != null && (old.path("historicalOnly").asBoolean() || !reference(old)))
            bad("历史规格或精确规格不能按参考资料覆盖，请用新编号补充或走专业核验");
        ObjectNode next = old == null ? json.object().put("key", key).put("productKey", productKey).put("active", true)
                .put("pricingMode", "REFERENCE").put("verificationStatus", "RECORDED") : old.deepCopy();
        if (old == null) next.set("rawSpec", json.object());
        next.put("label", present(fields, old, "label", 255, true));
        String allowed = SPECS.get(text(product, "category"));
        if (allowed == null) bad("产品类别尚不能维护具体规格");
        JsonNode input = fields.path("specs");
        if (fields.has("specs")) only(input, allowed);
        ObjectNode specs = old == null ? json.object() : old.path("specs").deepCopy();
        for (String field : allowed.split(" ")) {
            if (input.has(field)) {
                JsonNode value = input.get(field);
                if (!value.isNull() && !value.isTextual() && !value.isNumber() && !value.isBoolean()) bad("规格字段格式错误：" + field);
                if (value.isTextual() && (value.asText().isBlank() || value.asText().length() > 120))
                    bad("规格字段为空或太长：" + field);
                specs.set(field, value);
            } else if (!specs.has(field)) specs.putNull(field);
        }
        next.set("specs", specs);
        evidence(next, update);
        return next.put("version", revision(old));
    }

    private ObjectNode quote(GearUpdateProposal update, JsonNode fields, JsonNode catalog, JsonNode product,
                             ObjectNode variantInDelta, Instant now) {
        only(fields, "key variantKey amountCents packageQuantity packageUnit validUntil promotionEndDate referenceUse");
        String key = requiredKey(fields, "key"), variantKey = requiredKey(fields, "variantKey");
        String productKey = text(product, "key");
        JsonNode variant = variantInDelta != null && variantKey.equals(text(variantInDelta, "key"))
                ? variantInDelta : find(catalog, "variants", variantKey);
        if (variant == null || !Objects.equals(productKey, text(variant, "productKey"))
                || !variant.path("active").asBoolean() || variant.path("historicalOnly").asBoolean())
            bad("报价必须绑定本型号下已启用的具体规格");
        JsonNode old = find(catalog, "quotes", key);
        if (old != null && (!reference(old) || !Objects.equals(productKey, text(old, "sourceProductKey"))
                || !Objects.equals(variantKey, text(old, "variantKey"))))
            bad("已有报价编号的规格或价格口径不同，请保留旧记录并使用新编号");
        if (old != null) {
            String oldDate = old.path("collectedDate").asText("");
            Instant oldTime = time(old.get("collectedAt"));
            if (oldDate.isBlank() && oldTime != null) oldDate = oldTime.atZone(java.time.ZoneOffset.UTC).toLocalDate().toString();
            if (update.getObservedDate().toString().compareTo(oldDate) < 0)
                bad("更早的价格记录不能覆盖较新的观察记录");
        }
        long cents = boundedInteger(fields.get("amountCents"), 0, 100_000_000, "金额须为整数分");
        long quantity = boundedInteger(fields.get("packageQuantity"), 1, 1000, "每包装件数须为正整数");
        String unit = present(fields, null, "packageUnit", 20, true);
        String category = text(product, "category");
        String required = switch (category) {
            case "DECK" -> "PIECE"; case "GRIP" -> "SHEET"; case "HARDWARE" -> "BOLT_NUT_PAIR"; default -> category;
        };
        if (!required.equals(unit)) bad("包装单位必须按这一装备类别核实");
        String validity = present(fields, null, "validUntil", 35, false);
        String promotion = present(fields, null, "promotionEndDate", 10, false);
        if (validity != null && promotion != null) bad("有带时区的准确截止时间时，不另填只到日的期限");
        if (validity != null && time(fields.get("validUntil")) == null) bad("报价截止要填写带时区的时间");
        if (promotion != null) {
            try { LocalDate.parse(promotion); } catch (RuntimeException ex) { bad("请填写正确的活动结束日期"); }
        }
        if (fields.has("referenceUse") && !fields.path("referenceUse").isBoolean()) bad("估价开关字段格式错误");
        ObjectNode next = json.object().put("key", key).put("sourceProductKey", productKey).put("variantKey", variantKey)
                .put("version", revision(old)).put("currency", "CNY").put("amountCents", cents)
                .put("displayPrice", BigDecimal.valueOf(cents, 2).toPlainString() + " 元")
                .put("priceKind", "EXACT").put("market", "CN").put("purchaseScope", "SOURCE_PACKAGE")
                .put("packageQuantity", quantity).put("packageUnit", unit)
                .putNull("shippingCents").putNull("taxCents").put("landedPriceConfirmed", false).putNull("collectedAt")
                .put("collectedDate", update.getObservedDate().toString()).put("verificationStatus", "RECORDED")
                .put("pricingMode", "REFERENCE").put("active", false);
        next.put("validUntil", validity);
        if (promotion != null) next.set("promotion", json.object().put("endDate", promotion).put("precision", "DATE")
                .putNull("timezone").put("sourceText", "审核确认的来源截止日 " + promotion).put("evidenceRef", evidenceRef(update)));
        next.set("priceAssumptions", json.array().add("按来源中具体规格和包装估算；未确认库存、税费或运费。"));
        boolean referenceUse = fields.path("referenceUse").asBoolean();
        // Not having an observed end is not evidence that a new price is still usable.
        next.put("active", referenceUse && (validity != null || promotion != null) && currentReferenceTime(next, now));
        evidence(next, update);
        return next;
    }

    private void evidence(ObjectNode row, GearUpdateProposal update) {
        ArrayNode sources = row.path("sources").isArray() ? row.withArray("sources") : json.array();
        // The rider's title/notes belong to the private proposal, not the public catalogue.
        sources.add(json.object().put("url", update.getSourceUrl())
                .put("title", "已核对来源 · " + URI.create(update.getSourceUrl()).getHost())
                .putNull("collectedAt").put("collectedDate", update.getObservedDate().toString())
                .put("verificationStatus", "RECORDED").put("evidenceRef", evidenceRef(update))
                .put("note", "管理员审核的来源记录，不表示实时报价或规格全面核实。"));
        row.set("sources", sources);
    }

    static String evidenceRef(GearUpdateProposal update) { return "gear-update:" + update.getId(); }

    static JsonNode find(JsonNode catalogue, String group, String key) {
        if (key != null) for (JsonNode row : catalogue.path(group)) if (key.equals(text(row, "key"))) return row;
        return null;
    }

    static String key(JsonNode fields, String name) {
        String key = present(fields, null, name, 200, false);
        if (key != null && !stableKey(key)) bad("编号只可使用英文、数字、点、下划线和短横线：" + name);
        return key;
    }
    static String requiredKey(JsonNode fields, String name) {
        String value = key(fields, name);
        if (value == null) bad("请填写编号：" + name);
        return value;
    }
    static String present(JsonNode fields, JsonNode old, String name, int max, boolean required) {
        JsonNode value = fields.has(name) ? fields.get(name) : (old == null ? null : old.get(name));
        if (value != null && !value.isNull() && !value.isTextual()) bad("字段必须为文本：" + name);
        String trimmed = value == null || value.isNull() ? null : value.asText().strip();
        if (trimmed != null && trimmed.isEmpty()) trimmed = null;
        if ((required && trimmed == null) || (trimmed != null && trimmed.length() > max)) bad("字段为空或太长：" + name);
        return trimmed;
    }
    static Long numeric(JsonNode n) { return integer(n, 1) ? n.longValue() : null; }
    static long boundedInteger(JsonNode n, long min, long max, String error) {
        if (!integer(n, min) || n.longValue() > max) bad(error);
        return n.longValue();
    }
    static void only(JsonNode node, String permitted) {
        if (node == null || !node.isObject()) bad("审核字段必须为对象");
        var allowed = words(permitted);
        node.fieldNames().forEachRemaining(f -> { if (!allowed.contains(f)) bad("不允许的字段：" + f); });
    }
    static void bad(String message) { throw new BoardRequestException(400, message); }
    private static long revision(JsonNode old) {
        if (old == null) return 1;
        if (version(old) == Long.MAX_VALUE) bad("记录版本超过上限");
        return version(old) + 1;
    }
    private static boolean same(String a, String b) {
        return b != null && a.strip().replaceAll("\\s+", " ").equalsIgnoreCase(b.strip().replaceAll("\\s+", " "));
    }
}
