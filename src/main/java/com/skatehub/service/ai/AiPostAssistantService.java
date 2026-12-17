package com.skatehub.service.ai;

import com.skatehub.pojo.ai.AiPostPolishRequest;
import com.skatehub.pojo.ai.AiPostPolishResponse;
import com.skatehub.pojo.ai.AiRequest;
import com.skatehub.pojo.ai.AiResponse;
import com.skatehub.util.AiUtils;
import com.skatehub.util.BizException;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.text.Normalizer;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class AiPostAssistantService {

    private static final List<String> ALLOWED_CATEGORIES = com.skatehub.util.PostCategoryOptions.CREATE;
    // Conservative check for newly introduced numbers/addresses. It does not establish factual accuracy.
    private static final Pattern FACT_TOKEN = Pattern.compile("(?iu)https?://\\S+|www\\.\\S+|[+−-]?\\p{Nd}+(?:[.,:/-]\\p{Nd}+)*%?");

    private final AiGatewayService aiGatewayService;

    public AiPostPolishResponse polish(AiPostPolishRequest request) {
        String title = clean(request.getTitle());
        String content = clean(request.getContent());
        if (title.isEmpty() && content.isEmpty()) {
            throw new BizException("请先填写要润色的标题或正文");
        }
        AiResponse response;
        try {
            response = aiGatewayService.chat(buildAiRequest(request));
        } catch (BizException exception) {
            throw new BizException("AI 发帖助手调用失败: " + exception.getMessage());
        }

        if (response == null || !StringUtils.hasText(response.getContent())) {
            throw new BizException("AI 发帖助手未返回有效内容");
        }

        AiPostPolishResponse result = parseResponse(response.getContent());
        if (result == null) throw new BizException("AI 发帖助手返回结果为空");
        normalizeResult(result, title, content, clean(request.getCategory()));
        return result;
    }

    private AiRequest buildAiRequest(AiPostPolishRequest request) {
        return AiRequest.builder()
                .scene("post_polish")
                .systemPrompt(buildSystemPrompt())
                .userPrompt(buildUserPrompt(request))
                .temperature(0.4D)
                .maxTokens(1200)
                .responseFormat("json_object")
                .build();
    }

    private String buildSystemPrompt() {
        return "你是滑板社区的发帖助手。请根据用户提供的标题和正文，输出结构化 JSON，"
                + "只优化已有内容的表达和排版，不扩写事实，不更改已有时间、地点、人物、数量、经历、成效、引语或链接。"
                + "不从缺失的字段推断信息；标题或正文未填写时，该字段返回 null，已填字段没有必要修改也可返回 null。"
                + "只返回 JSON，不要 Markdown 代码块。可采用字段：title、content、category。"
                + "category 是独立的可选分类建议；参考用户原分类，仅在有明确依据时从以下分类选择，否则返回 null："
                + String.join("、", ALLOWED_CATEGORIES) + "。"
                + "summary、riskTips 仅供作者查看，不进入帖子；摘要仅概括原稿，风险不确定或没有则返回空数组。";
    }

    private String buildUserPrompt(AiPostPolishRequest request) {
        return "请润色下面这篇滑板社区帖子，并按要求返回 JSON。\n"
                + "原始标题：\n" + sourceLabel(request.getTitle()) + "\n\n"
                + "原始正文：\n" + sourceLabel(request.getContent()) + "\n\n"
                + "作者原分类：\n" + sourceLabel(request.getCategory());
    }

    private AiPostPolishResponse parseResponse(String content) {
        return AiUtils.parseJson(content, AiPostPolishResponse.class);
    }

    private static String clean(String value) {
        return value == null ? "" : value.strip();
    }

    private static String sourceLabel(String value) {
        String clean = clean(value);
        return clean.isEmpty() ? "（未填写，不补写）" : clean;
    }

    private static Set<String> factTokens(String text) {
        return FACT_TOKEN.matcher(Normalizer.normalize(text, Normalizer.Form.NFKC)).results()
                .map(hit -> hit.group().replaceAll("[。；，、,.!?！？)）]+$", ""))
                .collect(Collectors.toSet());
    }

    private static String textSuggestion(String value, String original, int max, Set<String> supportedFacts) {
        String suggestion = clean(value);
        if (original.isEmpty() || suggestion.isEmpty() || suggestion.length() > max || suggestion.equals(original)
                || !supportedFacts.containsAll(factTokens(suggestion))) return null;
        return suggestion;
    }

    private void normalizeResult(AiPostPolishResponse result, String title, String content, String category) {
        Set<String> sourceFacts = factTokens(title + "\n" + content);
        result.setTitle(textSuggestion(result.getTitle(), title, 100, sourceFacts));
        result.setContent(textSuggestion(result.getContent(), content, 20000, sourceFacts));
        String recommended = clean(result.getCategory());
        result.setCategory(ALLOWED_CATEGORIES.contains(recommended) && !recommended.equals(category) ? recommended : null);
        String summary = clean(result.getSummary());
        result.setSummary(summary.length() <= 1000 && !summary.isEmpty() && sourceFacts.containsAll(factTokens(summary)) ? summary : null);
        result.setRiskTips(AiUtils.normalizeList(result.getRiskTips()).stream().filter(tip -> tip.length() <= 300).limit(6).toList());
    }
}
