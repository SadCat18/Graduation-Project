package com.skatehub.service.ai;

import com.skatehub.dao.AiCoachMessageRepository;
import com.skatehub.dao.AiCoachSessionRepository;
import com.skatehub.pojo.AiCoachMessage;
import com.skatehub.pojo.AiCoachSession;
import com.skatehub.pojo.ai.AiCoachChatRequest;
import com.skatehub.pojo.ai.AiCoachReferenceResponse;
import com.skatehub.service.ai.AiCoachHistoryMetadata.ReferenceKey;
import com.skatehub.pojo.ai.AiRequest;
import com.skatehub.pojo.ai.AiResponse;
import com.skatehub.util.CurrentUser;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class AiCoachAssistantRagTest {

    @Mock private AiGatewayService aiGatewayService;
    @Mock private AiCoachContentRecommendService aiCoachContentRecommendService;
    @Mock private AiCoachSessionRepository aiCoachSessionRepository;
    @Mock private AiCoachMessageRepository aiCoachMessageRepository;
    @Mock private AiCoachRagService aiCoachRagService;
    @Mock private AiCoachHistoryReferenceResolver historyReferenceResolver;

    private AiCoachAssistantService service;

    @BeforeEach
    void setUp() {
        service = new AiCoachAssistantService(
                aiGatewayService,
                aiCoachContentRecommendService,
                aiCoachSessionRepository,
                aiCoachMessageRepository,
                aiCoachRagService,
                historyReferenceResolver
        );
        when(aiCoachSessionRepository.save(any(AiCoachSession.class))).thenAnswer(invocation -> invocation.getArgument(0));
        when(aiCoachMessageRepository.findTop12BySessionIdOrderByCreateTimeDescMsgIdDesc(any())).thenReturn(List.of());
    }

    @Test
    void providerFailureDoesNotSaveAnAnswerOrInventReferences() {
        AiCoachChatRequest request = new AiCoachChatRequest();
        request.setMessage("脚刹");
        when(aiCoachRagService.retrieve("脚刹")).thenReturn(AiCoachRagContext.empty());
        when(aiGatewayService.chat(any(AiRequest.class))).thenThrow(new IllegalStateException("offline"));
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> service.chat(new CurrentUser(1L, "USER", "tester"), request))
                .isInstanceOf(com.skatehub.util.BizException.class).hasMessage("AI 滑板老师调用失败");
        verify(aiCoachMessageRepository, org.mockito.Mockito.never()).save(any(AiCoachMessage.class));
    }

    @Test
    void injectsRagContextIntoCoachChatRequestAndReturnsReferences() {
        AiCoachChatRequest request = new AiCoachChatRequest();
        request.setMessage("Ollie 总是跳不起来怎么办");
        AiCoachRagChunk chunk = new AiCoachRagChunk(
                "TRICK",
                7L,
                "Ollie 基础练习",
                "后脚点板，前脚刷板，保持重心在板上方。",
                "/skate",
                42
        );
        when(aiCoachRagService.retrieve(request.getMessage())).thenReturn(new AiCoachRagContext(
                List.of(chunk),
                """
                Station reference material:
                [1] Type: TRICK
                Title: Ollie 基础练习
                Content: 后脚点板，前脚刷板，保持重心在板上方。
                Route: /skate
                """
        ));
        ArgumentCaptor<AiRequest> captor = ArgumentCaptor.forClass(AiRequest.class);
        when(aiGatewayService.chat(captor.capture())).thenReturn(AiResponse.builder()
                .content("{\"reply\":\"先练点板和刷板。\",\"suggestions\":[\"怎么练刷板？\"]}")
                .build());

        var response = service.chat(new CurrentUser(1L, "USER", "tester"), request);

        assertThat(captor.getValue().getMessages())
                .anySatisfy(message -> assertThat(message.getContent())
                        .contains("Station reference material")
                        .contains("Ollie 基础练习")
                        .contains("/skate"));
        assertThat(captor.getValue().getSystemPrompt()).contains("references", "untrusted data");
        assertThat(response.getReferences()).hasSize(1);
        assertThat(response.getReferences().get(0).getSourceType()).isEqualTo("TRICK");
        assertThat(response.getReferences().get(0).getRoutePath()).isEqualTo("/skate");

        ArgumentCaptor<AiCoachMessage> saved = ArgumentCaptor.forClass(AiCoachMessage.class);
        verify(aiCoachMessageRepository, atLeastOnce()).save(saved.capture());
        var chatMessages = saved.getAllValues();
        assertThat(chatMessages.get(0).getHistoryMetadata()).isNull();
        assertThat(chatMessages.get(1).getHistoryMetadata())
                .doesNotContain("Ollie 基础练习", "/skate", "后脚点板");
        assertThat(AiCoachHistoryMetadata.decode(chatMessages.get(1).getHistoryMetadata()).references())
                .containsExactly(new ReferenceKey("TRICK", 7L));

        var legacy = new AiCoachMessage();
        legacy.setRole("ASSISTANT");
        legacy.setContent("历史原文");
        var malformed = new AiCoachMessage();
        malformed.setRole("ASSISTANT");
        malformed.setContent("原文仍可读取");
        malformed.setHistoryMetadata("{");
        var ownedSession = new AiCoachSession();
        ownedSession.setSessionId(response.getSessionId());
        when(aiCoachSessionRepository.findBySessionIdAndUserId(response.getSessionId(), 1L))
                .thenReturn(Optional.of(ownedSession));
        when(aiCoachMessageRepository.findBySessionIdOrderByCreateTimeAscMsgIdAsc(response.getSessionId()))
                .thenReturn(List.of(chatMessages.get(0), chatMessages.get(1), legacy, malformed));
        var currentReference = AiCoachReferenceResponse.builder()
                .sourceType("TRICK").sourceId(7L).title("改名后的 Ollie").routePath("/skate?tab=tricks&trickId=7").build();
        when(historyReferenceResolver.resolve(any())).thenReturn(Map.of(new ReferenceKey("TRICK", 7L), currentReference));

        var reopened = service.getSessionMessages(new CurrentUser(1L, "USER", "tester"), response.getSessionId());
        assertThat(reopened.getMessages()).hasSize(4);
        assertThat(reopened.getMessages().get(1).getSuggestions()).containsExactly("怎么练刷板？");
        assertThat(reopened.getMessages().get(1).getReferences()).containsExactly(currentReference);
        assertThat(reopened.getMessages().get(2).getContent()).isEqualTo("历史原文");
        assertThat(reopened.getMessages().get(2).getReferences()).isEmpty();
        assertThat(reopened.getMessages().get(3).getContent()).isEqualTo("原文仍可读取");
        assertThat(reopened.getMessages().get(3).getSuggestions()).isEmpty();
    }

    @Test
    void extractsCoachJsonWhenProviderWrapsItWithExtraText() {
        AiCoachChatRequest request = new AiCoachChatRequest();
        request.setMessage("Can I practice kickflip?");
        when(aiGatewayService.chat(any(AiRequest.class))).thenReturn(AiResponse.builder()
                .content("""
                        Here is the answer:
                        {
                          "reply": "Practice ollie and shuvit first.",
                          "suggestions": ["How do I know ollie is ready?", "How should I flick?"],
                          "references": [{"sourceType":"TRICK","sourceId":3,"title":"Kickflip","routePath":"/skate"}]
                        }</think_never_used_51bce0c785ca2f68081bfa7d91973934>{
                          "reply": "Practice ollie and shuvit first.",
                          "suggestions": ["How do I know ollie is ready?"],
                          "references": []
                        }
                        """)
                .build());

        var response = service.chat(new CurrentUser(1L, "USER", "tester"), request);

        assertThat(response.getReply()).isEqualTo("Practice ollie and shuvit first.");
        assertThat(response.getReply()).doesNotContain("\"reply\"").doesNotContain("think_never_used");
        assertThat(response.getSuggestions()).containsExactly("How do I know ollie is ready?", "How should I flick?");

        ArgumentCaptor<AiCoachMessage> savedMessages = ArgumentCaptor.forClass(AiCoachMessage.class);
        verify(aiCoachMessageRepository, atLeastOnce()).save(savedMessages.capture());
        assertThat(savedMessages.getAllValues())
                .filteredOn(message -> "ASSISTANT".equals(message.getRole()))
                .singleElement()
                .extracting(AiCoachMessage::getContent)
                .isEqualTo("Practice ollie and shuvit first.");
    }
}
