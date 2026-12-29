package com.skatehub.service.ai;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class AiCoachPassageTest {
    @Test
    void preservesShortTextAndFallsBackToIntactPrefixWhenOnlyTitleMatches() {
        assertThat(select("好。")).isEqualTo("好。");
        assertThat(select("字".repeat(219) + "🛹尾声")).isEqualTo("字".repeat(219) + "...");
        assertThat(select("字".repeat(218) + "🧑‍🦽尾声")).isEqualTo("字".repeat(218) + "...");
    }

    @Test
    void keepsSentenceAcrossPositionsAndPreservesAdjacentNegation() {
        String key = "不要猛踩脚刹，先保持平衡。";
        for (int before : List.of(0, 100, 200)) {
            String text = "无关。".repeat(before) + "先检查地面。" + key + "再逐步减速。" + "末段。".repeat(200 - before);
            String passage = select(text);
            assertThat(passage).contains("先检查地面。" + key + "再逐步减速。").hasSizeLessThanOrEqualTo(226);
            assertThat(text).contains(passage.replace("...", ""));
        }
    }

    @Test
    void anchorsOversizeSentenceOnHitAndPrefersDistinctTermsOverRepetition() {
        String text = "脚刹".repeat(200) + "。" + "🛹".repeat(300) + "不要猛踩脚刹，注意平衡" + "🛹".repeat(200);
        String passage = select(text);
        assertThat(passage).contains("不要猛踩脚刹，注意平衡").hasSizeLessThanOrEqualTo(226);
        assertThat(passage.codePoints().anyMatch(c -> c >= 0xd800 && c <= 0xdfff)).isFalse();
    }

    private String select(String text) {
        return AiCoachPassage.select(text, List.of("脚刹", "平衡"), 220);
    }
}
