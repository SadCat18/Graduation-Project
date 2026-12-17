package com.skatehub.board;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.stream.StreamSupport;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** Fictional prices/specs used to establish ranking and validation behavior, not catalogue evidence. */
class StudioRecommendationServiceTest {
    private static final Instant NOW = Instant.parse("2026-12-17T04:00:00Z");
    final BoardDatasetValidator json = new BoardDatasetValidator(new ObjectMapper());
    final BoardCatalogService catalog = mock(BoardCatalogService.class);
    final BoardCalculationService calculation = new BoardCalculationService(catalog,json);
    final StudioRecommendationService studio = new StudioRecommendationService(catalog,calculation,json);
    ObjectNode data;

    @BeforeEach void setUp() {
        data=BoardCalculationTest.assembly(json);
        when(catalog.calculationCatalog()).thenAnswer(call->data.deepCopy());
        calculation.calculationClock(Clock.fixed(NOW, ZoneOffset.UTC));
        for(JsonNode quote:data.path("quotes"))((ObjectNode)quote).put("collectedAt",NOW.minusSeconds(10).toString()).put("validUntil",NOW.plusSeconds(3600).toString());
    }

    @Test void purposeAndSurfaceChangeTheWheelWithoutReplacingLockedParts() {
        ObjectNode soft=variant("WHEEL","SYN-V-WHEEL-SOFT",101);
        soft.withObject("specs").put("diameterMm",54).put("hardnessValue",78);
        ObjectNode locked=json.object().put("DECK","SYN-V-DECK").put("TRUCK","SYN-V-TRUCK");
        JsonNode action=studio.recommend(request("ACTION","SMOOTH",2000L,locked));
        JsonNode cruise=studio.recommend(request("CRUISE","ROUGH",2000L,locked));
        assertThat(action.path("state").asText()).isEqualTo("OK");
        assertThat(cruise.path("state").asText()).isEqualTo("OK");
        assertThat(top(action).path("selection").path("WHEEL").asText()).isEqualTo("SYN-V-WHEEL");
        assertThat(top(cruise).path("selection").path("WHEEL").asText()).isEqualTo("SYN-V-WHEEL-SOFT");
        JsonNode rough=top(cruise).path("evaluation");
        assertThat(rough.path("demand").path("studioSurface").asText()).isEqualTo("ROUGH");
        assertThat(rough.path("demand").path("preference").asText()).isEqualTo("COMFORT");
        assertThat(top(action).path("evaluation").path("demand").path("preference").asText()).isEqualTo("UNSURE");
        ObjectNode uiEvaluation=json.object();
        uiEvaluation.set("demand",rough.path("demand")); uiEvaluation.set("selection",rough.path("selection"));
        assertThat(calculation.evaluate(uiEvaluation).path("calculationVersion")).isEqualTo(rough.path("calculationVersion"));
        assertThatThrownBy(()->calculation.demand(BoardCalculationTest.demand(json).put("studioSurface","ROUGH")))
                .isInstanceOf(BoardRequestException.class);
        for(JsonNode result:List.of(action,cruise))for(JsonNode offer:result.path("alternatives")) {
            assertThat(offer.path("selection").path("DECK").asText()).isEqualTo("SYN-V-DECK");
            assertThat(offer.path("selection").path("TRUCK").asText()).isEqualTo("SYN-V-TRUCK");
        }
        JsonNode requestWithNewLock=studio.recommend(request("ACTION","SMOOTH",2000L,locked.deepCopy().put("WHEEL","SYN-V-WHEEL-SOFT")));
        assertThat(top(requestWithNewLock).path("selection").path("WHEEL").asText()).isEqualTo("SYN-V-WHEEL-SOFT");
    }

    @Test void lockedMissingWrongCategoryAndKnownMismatchNeverGetSilentlySubstituted() {
        JsonNode removed=studio.recommend(request("BALANCED","MIXED",null,json.object().put("DECK","FORMER-DECK")));
        assertThat(removed.path("lockedSelection").path("DECK").asText()).isEqualTo("FORMER-DECK");
        assertThat(removed.path("state").asText()).isEqualTo("NO_MATCH");
        assertThat(removed.path("alternatives").isEmpty()).isTrue();
        assertThat(removed.path("missing").toString()).contains("DECK:LOCKED_UNAVAILABLE");
        JsonNode wrong=studio.recommend(request("BALANCED","MIXED",null,json.object().put("TRUCK","SYN-V-WHEEL")));
        assertThat(wrong.path("alternatives").isEmpty()).isTrue();
        assertThat(wrong.path("lockedSelection").path("TRUCK").asText()).isEqualTo("SYN-V-WHEEL");
        BoardTestData.find(data,"variants","SYN-V-DECK").withObject("specs").put("widthInch",10);
        variant("DECK","SYN-V-DECK-FIT",50).withObject("specs").put("widthInch",8);
        JsonNode impossible=studio.recommend(request("BALANCED","MIXED",null,json.object().put("DECK","SYN-V-DECK")));
        assertThat(impossible.path("alternatives").isEmpty()).isTrue();
        assertThat(impossible.path("missing").toString()).contains("LOCKED_PARTS_NO_COMPATIBLE_ASSEMBLY");
        assertThat(top(studio.recommend(request("BALANCED","MIXED",null,json.object()))).path("selection").path("DECK").asText())
                .isEqualTo("SYN-V-DECK-FIT");
    }

    @Test void budgetBoundIsExactAndNoBudgetRoundTripsThroughTheExistingEvaluator() {
        JsonNode inside=studio.recommend(request("BALANCED","MIXED",1747L,json.object()));
        assertThat(inside.path("state").asText()).isEqualTo("OK");
        assertThat(top(inside).path("evaluation").path("totalCents").asLong()).isEqualTo(1747);
        JsonNode shortBudget=studio.recommend(request("BALANCED","MIXED",1746L,json.object()));
        assertThat(shortBudget.path("state").asText()).isEqualTo("BUDGET_INSUFFICIENT");
        assertThat(shortBudget.path("shortfallCents").asLong()).isEqualTo(1);
        assertThat(shortBudget.path("minimumFeasiblePlan").path("evaluation").path("totalCents").asLong()).isEqualTo(1747);
        ObjectNode noBudget=request("BALANCED","MIXED",null,json.object());noBudget.remove("budgetCents");
        JsonNode e=top(studio.recommend(noBudget)).path("evaluation");
        assertThat(e.path("demand").path("budgetCents").isNull()).isTrue();
        assertThat(e.path("budgetDeltaCents").isNull()).isTrue();
        assertThat(e.path("totalCents").asLong()).isEqualTo(1747);
        assertThat(e.path("demand").path("pricingPolicy").asText()).isEqualTo("KNOWN_PACKAGES");
        ObjectNode again=json.object();again.set("demand",e.path("demand"));again.set("selection",e.path("selection"));
        assertThat(calculation.evaluate(again).path("calculationVersion")).isEqualTo(e.path("calculationVersion"));
        assertThatThrownBy(()->studio.recommend(noBudget.deepCopy().put("budgetCents",0))).isInstanceOf(BoardRequestException.class);
        assertThatThrownBy(()->studio.recommend(noBudget.deepCopy().put("budgetCents",100.2))).isInstanceOf(BoardRequestException.class);
    }

    @Test void boundedSearchFindsLateAffordableCombinationInsteadOfSpendingAllEffortOnTheFirstCore() {
        for(int i=0;i<27;i++) {
            variant("DECK","SYN-V-DECK-START-"+i,101);
            variant("WHEEL","SYN-V-WHEEL-START-"+i,101);
        }
        for(int i=0;i<9;i++)variant("TRUCK","SYN-V-TRUCK-START-"+i,101);
        variant("DECK","SYN-V-DECK-Z-LATE",25);
        variant("TRUCK","SYN-V-TRUCK-Z-LATE",40);
        variant("WHEEL","SYN-V-WHEEL-Z-LATE",45);
        JsonNode response=studio.recommend(request("BALANCED","MIXED",1340L,json.object()));
        assertThat(response.path("state").asText()).isEqualTo("OK");
        assertThat(response.path("searchTruncated").asBoolean()).isTrue();
        assertThat(response.path("evaluatedCount").asInt()).isBetween(2,StudioRecommendationService.EVALUATION_LIMIT);
        JsonNode offer=top(response);
        assertThat(offer.path("selection").path("DECK").asText()).isEqualTo("SYN-V-DECK-Z-LATE");
        assertThat(offer.path("selection").path("TRUCK").asText()).isEqualTo("SYN-V-TRUCK-Z-LATE");
        assertThat(offer.path("selection").path("WHEEL").asText()).isEqualTo("SYN-V-WHEEL-Z-LATE");
        assertThat(offer.path("evaluation").path("totalCents").asLong()).isEqualTo(1325L);
        assertThat(studio.recommend(request("BALANCED","MIXED",1340L,json.object()))).isEqualTo(response);
    }

    @Test void affordableSuggestionsCoverDistinctCoreChoicesInsteadOfDuplicatingAccessories() {
        variant("DECK","SYN-V-DECK-ALT",130);
        variant("TRUCK","SYN-V-TRUCK-ALT",130);
        variant("WHEEL","SYN-V-WHEEL-ALT",130);
        for(int i=0;i<8;i++)variant("BEARING","SYN-V-BEARING-ALT-"+i,101);
        JsonNode response=studio.recommend(request("BALANCED","MIXED",3000L,json.object()));
        assertThat(response.path("state").asText()).isEqualTo("OK");
        var cores=StreamSupport.stream(response.path("alternatives").spliterator(),false)
                .map(item->List.of(item.path("selection").path("DECK"),item.path("selection").path("TRUCK"),item.path("selection").path("WHEEL")))
                .toList();
        assertThat(cores).hasSize(3).doesNotHaveDuplicates();
    }

    @Test void unresolvedPackageOrExpiredQuoteIsNeverSilentlyCountedOrCalledOverBudget() {
        ObjectNode unavailable=BoardTestData.find(data,"quotes","SYN-Q-WHEEL").put("pricingMode","REFERENCE")
                .putNull("packageQuantity").putNull("packageUnit");
        unavailable.set("priceAssumptions",json.array().add("test records no known package quantity"));
        BoardTestData.find(data,"quotes","SYN-Q-DECK").put("validUntil",NOW.minusSeconds(1).toString());
        JsonNode response=studio.recommend(request("BALANCED","MIXED",1L,json.object()));
        assertThat(response.path("state").asText()).isEqualTo("INSUFFICIENT_DATA");
        assertThat(response.path("minimumFeasiblePlan").isNull()).isTrue();
        JsonNode e=top(response).path("evaluation");
        assertThat(top(response).path("tentative").asBoolean()).isTrue();
        assertThat(top(response).path("budgetStatus").asText()).isEqualTo("UNCONFIRMED");
        assertThat(e.path("totalCents").isNull()).isTrue();
        assertThat(e.path("knownSubtotalCents").asLong()).isPositive();
        assertThat(e.path("missing").toString()).contains("WHEEL:VALID_QUOTE_REQUIRED","DECK:VALID_QUOTE_REQUIRED");
        assertThat(e.toString()).doesNotContain("evidenceRef");
    }

    @Test void aFamilyLevelQuoteCannotSilentlyPriceASpecificStudioSizeEvenWithKnownPackaging() {
        ObjectNode generic=BoardTestData.find(data,"quotes","SYN-Q-WHEEL").deepCopy()
                .put("key","SYN-Q-WHEEL-FAMILY").put("pricingMode","REFERENCE").putNull("variantKey")
                .put("amountCents",1).put("packageQuantity",4).put("packageUnit","WHEEL");
        generic.set("priceAssumptions",json.array().add("Synthetic family-level offer, different size not confirmed"));
        data.withArray("quotes").add(generic);
        JsonNode strict=studio.recommend(request("BALANCED","MIXED",1800L,json.object()));
        assertThat(top(strict).path("evaluation").path("totalCents").asLong()).isEqualTo(1747);
        assertThat(top(strict).path("budgetStatus").asText()).isEqualTo("WITHIN_BUDGET");
        assertThat(top(strict).path("evaluation").toString()).doesNotContain("SYN-Q-WHEEL-FAMILY");
        ObjectNode legacy=json.object();
        legacy.set("demand",BoardCalculationTest.demand(json));
        legacy.set("selection",BoardCalculationTest.selection(json));
        assertThat(calculation.evaluate(legacy).path("totalCents").asLong()).isEqualTo(1339);
        BoardTestData.find(data,"quotes","SYN-Q-WHEEL").put("active",false);
        JsonNode noVariantPrice=studio.recommend(request("BALANCED","MIXED",1800L,json.object()));
        assertThat(top(noVariantPrice).path("evaluation").path("totalCents").isNull()).isTrue();
        assertThat(top(noVariantPrice).path("budgetStatus").asText()).isEqualTo("UNCONFIRMED");
    }

    @Test void emptyCatalogueReportsMissingWithoutManufacturingPartsOrPrices() {
        for(String group:BoardDatasetValidator.GROUPS)data.set(group,json.array());
        JsonNode result=studio.recommend(request("BALANCED","MIXED",10000L,json.object()));
        assertThat(result.path("state").asText()).isEqualTo("INSUFFICIENT_DATA");
        assertThat(result.path("alternatives").isEmpty()).isTrue();
        assertThat(result.path("evaluatedCount").asInt()).isZero();
        assertThat(result.path("missing").toString()).contains("DECK:MISSING_COMPONENT","WHEEL:MISSING_COMPONENT");
    }

    @Test void recordedReferenceBatchProducesUsefulDraftsWithoutClaimingACompletePrice() throws Exception {
        try(var file=Files.newInputStream(Path.of("docs/equipment-data/normalized-equipment.reference.v2.json"))) {
            data=(ObjectNode)json.read(file);
        }
        data.put("catalogVersion","b".repeat(64));
        String lockedDeck="DECK-001--width-8-25-length-31-95-wheelbase-14-25";
        JsonNode result=studio.recommend(request("CRUISE","ROUGH",60000L,json.object().put("DECK",lockedDeck)));
        assertThat(result.path("state").asText()).isEqualTo("INSUFFICIENT_DATA");
        assertThat(result.path("alternatives").size()).isPositive();
        assertThat(result.path("evaluatedCount").asInt()).isBetween(1,StudioRecommendationService.EVALUATION_LIMIT);
        for(JsonNode offer:result.path("alternatives")) {
            assertThat(offer.path("selection").path("DECK").asText()).isEqualTo(lockedDeck);
            assertThat(offer.path("tentative").asBoolean()).isTrue();
            assertThat(offer.path("budgetStatus").asText()).isEqualTo("UNCONFIRMED");
            assertThat(offer.path("evaluation").path("totalCents").isNull()).isTrue();
            assertThat(offer.path("evaluation").path("knownSubtotalCents").asLong()).isZero();
            assertThat(StreamSupport.stream(offer.path("evaluation").path("items").spliterator(),false)
                    .allMatch(line->line.path("lineTotalCents").isNull())).isTrue();
        }
    }

    @Test void studioTreatsRecordedWidthRecommendationAsPendingButKeepsAuthoritativeHardRules() {
        ObjectNode rule=BoardTestData.find(data,"rules","SYN-R-DECK_TRUCK_FIT");
        rule.put("pricingMode","REFERENCE");
        rule.withObject("conditions").put("deckMinInch",8.375).put("deckMaxInch",8.6);
        BoardTestData.find(data,"variants","SYN-V-DECK").withObject("specs").put("widthInch",8.25);
        ObjectNode input=json.object();
        input.set("demand",BoardCalculationTest.demand(json));
        input.set("selection",BoardCalculationTest.selection(json));
        assertThat(calculation.evaluate(input).path("validationState").asText()).isEqualTo("INCOMPATIBLE");
        ObjectNode locks=json.object().put("DECK","SYN-V-DECK").put("TRUCK","SYN-V-TRUCK");
        JsonNode result=studio.recommend(request("BALANCED","MIXED",2000L,locks));
        assertThat(result.path("state").asText()).isEqualTo("INSUFFICIENT_DATA");
        JsonNode choice=top(result);
        assertThat(choice.path("selection").path("DECK").asText()).isEqualTo("SYN-V-DECK");
        assertThat(choice.path("selection").path("TRUCK").asText()).isEqualTo("SYN-V-TRUCK");
        assertThat(choice.path("budgetStatus").asText()).isEqualTo("UNCONFIRMED");
        JsonNode e=choice.path("evaluation");
        assertThat(e.path("missing").toString()).contains("REFERENCE_DECK_FIT_REVIEW");
        assertThat(StreamSupport.stream(e.path("checks").spliterator(),false).filter(c->"DECK_TRUCK_FIT".equals(c.path("type").asText()))
                .allMatch(c->"INSUFFICIENT_DATA".equals(c.path("state").asText())&&c.path("explanation").asText().contains("选配建议"))).isTrue();
        rule.remove("pricingMode");
        assertThat(studio.recommend(request("BALANCED","MIXED",2000L,locks)).path("state").asText()).isEqualTo("NO_MATCH");
        ObjectNode recommendation=rule.deepCopy().put("pricingMode","REFERENCE").put("key","SYN-WIDTH-REFERENCE");
        recommendation.withObject("conditions").put("deckMinInch",8).put("deckMaxInch",8.7);
        data.withArray("rules").add(recommendation);
        assertThat(studio.recommend(request("BALANCED","MIXED",2000L,locks)).path("state").asText()).isEqualTo("NO_MATCH");
        assertThat(calculation.evaluate(input).path("validationState").asText()).isEqualTo("INSUFFICIENT_DATA");
    }

    @Test void anExplicitRequiredRiserCanBeSuggestedWithoutReplacingALockedPart() {
        BoardTestData.find(data,"rules","SYN-R-WHEEL_TRUCK_RISER").withObject("conditions").put("riserMode","REQUIRED").put("riserMinMm",3);
        JsonNode response=studio.recommend(request("ACTION","SMOOTH",3000L,json.object().put("WHEEL","SYN-V-WHEEL")));
        assertThat(response.path("state").asText()).isEqualTo("OK");
        assertThat(top(response).path("selection").path("WHEEL").asText()).isEqualTo("SYN-V-WHEEL");
        assertThat(top(response).path("selection").path("RISER").asText()).isEqualTo("SYN-V-RISER");
        assertThat(top(response).path("evaluation").path("checks").toString()).contains("WHEEL_TRUCK_RISER");
    }

    private ObjectNode request(String purpose,String surface,Long budget,JsonNode locks) {
        return json.object().put("purpose",purpose).put("surface",surface).put("budgetCents",budget).set("lockedSelection",locks);
    }
    private JsonNode top(JsonNode response) {
        assertThat(response.path("alternatives").size()).describedAs(response.path("state").asText()).isPositive();
        return response.path("alternatives").get(0);
    }
    private ObjectNode variant(String category,String key,long amount) {
        ObjectNode original=BoardTestData.find(data,"variants","SYN-V-"+category).deepCopy().put("key",key);
        data.withArray("variants").add(original);
        ObjectNode quote=BoardTestData.find(data,"quotes","SYN-Q-"+category).deepCopy().put("key","QUOTE-"+key)
                .put("variantKey",key).put("amountCents",amount);
        data.withArray("quotes").add(quote);
        if("TRUCK".equals(category))for(JsonNode rule:data.path("rules"))
            if(rule.path("scope").path("variantKeys").toString().contains("SYN-V-TRUCK"))
                ((ArrayNode)rule.path("scope").path("variantKeys")).add(key);
        return original;
    }
}
