package com.skatehub.service.ai;

import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

final class AiCoachPassage {
    private static final Pattern SENTENCE = Pattern.compile("[^。！？!?；;.\\r\\n]+[。！？!?；;.]*");
    private static final Pattern GRAPHEME = Pattern.compile("\\X");

    private AiCoachPassage() {}

    static String select(String text, List<String> tokens, int budget) {
        if (text.length() <= budget) return text;

        // Count each term once per sentence. Keep the first equal-scoring passage.
        var sentences = SENTENCE.matcher(text);
        int best = 0;
        int start = 0;
        while (sentences.find()) {
            String sentence = sentences.group().toLowerCase(Locale.ROOT);
            int score = 0;
            int anchor = -1;
            int longest = 0;
            for (String token : tokens) {
                int hit = sentence.indexOf(token);
                if (hit < 0) continue;
                score += Math.min(8, token.length());
                if (token.length() > longest) {
                    anchor = hit;
                    longest = token.length();
                }
            }
            if (score <= best) continue;
            best = score;
            int length = sentences.end() - sentences.start();
            // Keep a short sentence whole, or center a long one on its strongest term.
            int offset = length <= budget ? -(budget - length) / 2 : anchor - (budget - longest) / 2;
            start = Math.max(0, Math.min(text.length() - budget, sentences.start() + offset));
        }

        // Without a body match the prefix is the only evidence-based fallback.
        var chars = GRAPHEME.matcher(text);
        int from = 0;
        int to = 0;
        while (chars.find()) {
            if (chars.start() < start) continue;
            if (to == 0) from = chars.start();
            if (chars.end() - from > budget) break;
            to = chars.end();
        }
        if (to == 0) return "...";
        return (from > 0 ? "..." : "") + text.substring(from, to) + (to < text.length() ? "..." : "");
    }
}
