package com.skatehub.util;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.skatehub.config.RateLimitProperties;
import com.skatehub.service.RateLimitService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

class PrivateMessageRateLimitTest {
    private static final String BASE = "/api/messages/conversations/";
    private final Map<String, Long> counts = new HashMap<>();
    private final StringRedisTemplate redis = mock(StringRedisTemplate.class);
    private final ObjectMapper json = new ObjectMapper();
    private RateLimitFilter filter;

    @BeforeEach
    @SuppressWarnings("unchecked")
    void setup() {
        var properties = new RateLimitProperties();
        properties.setEnabled(true);
        ValueOperations<String, String> values = mock(ValueOperations.class);
        when(redis.opsForValue()).thenReturn(values);
        when(values.increment(anyString())).thenAnswer(i -> counts.merge(i.getArgument(0), 1L, Long::sum));
        filter = new RateLimitFilter(new RateLimitService(redis, properties), properties, json);
        login("USER", 7L);
    }

    private void login(String role, long id) {
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(
                new CurrentUser(id, role, "fixture"), null, List.of()));
    }

    @AfterEach
    void clear() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void openingAndClosingVideosDoesNotConsumeSendOrReadBudgets() throws Exception {
        String path = BASE + "2/messages/3/video";
        for (int i = 0; i < 30; i++) {
            check("POST", path, null, 200);
            check("DELETE", path, null, 200);
        }
        check("POST", path, null, 429);
        check("GET", path, null, 200);
        check("HEAD", path, null, 200);
        check("POST", BASE + "2/send", "application/json", 200);
        check("POST", BASE + "2/read", "application/json", 200);
    }

    private void check(String method, String path, String contentType, int expected) throws Exception {
        var request = new MockHttpServletRequest(method, path);
        request.setContentType(contentType);
        var response = new MockHttpServletResponse();
        filter.doFilter(request, response, (req, res) -> response.setHeader("Reached", "yes"));
        assertThat(response.getStatus()).as(path).isEqualTo(expected);
        assertThat(response.containsHeader("Reached")).isEqualTo(expected == 200);
        if (expected == 429 && path.startsWith("/api/messages/")) {
            var error = json.readTree(response.getContentAsString(StandardCharsets.UTF_8));
            assertThat(error.path("code").asInt()).isEqualTo(429);
            assertThat(error.path("message").asText()).isEqualTo("私信操作过于频繁，请稍后重试");
        }
    }

    @Test
    void textAndReceiptsShareAcrossThreadsButNotAccountsOrRoles() throws Exception {
        for (int i = 1; i <= 60; i++) {
            String thread = BASE + i;
            check("POST", thread + "/send", "application/json", 200);
            check("POST", thread + "/read", "application/json", 200);
            check("POST", thread + "/messages/8/listened", null, 200);
            check("GET", thread + "/messages", null, 200);
        }
        assertThat(counts).containsOnlyKeys("rate-limit:messages:text:user:7", "rate-limit:messages:receipt:user:7");
        verify(redis).expire("rate-limit:messages:text:user:7", Duration.ofMinutes(1));
        verify(redis).expire("rate-limit:messages:receipt:user:7", Duration.ofMinutes(1));
        check("POST", BASE + "999/send", "application/json", 429);
        check("POST", BASE + "999/read", null, 429);
        check("POST", BASE + "999/messages/12/listened", null, 429);
        check("GET", BASE + "1/messages", null, 200);
        check("POST", BASE + "1/send", "multipart/form-data; boundary=abc", 200);
        login("ADMIN", 7L);
        check("POST", BASE + "1/send", "application/json", 200);
        check("POST", BASE + "1/read", null, 200);
        login("USER", 8L);
        check("POST", BASE + "1/send", "application/json", 200);
    }

    @Test
    void attachmentsRemainBoundedAndPostAndUploadLimitsStaySeparate() throws Exception {
        for (int i = 1; i <= 11; i++) {
            int status = i <= 10 ? 200 : 429;
            check("POST", BASE + i + "/send", "Multipart/Form-Data; boundary=x", status);
            check("POST", "/api/posts", "application/json", status);
            check("POST", "/api/messages/conversations", "application/json", status);
        }
        for (int i = 1; i <= 6; i++) {
            check("POST", "/api/files/upload/image", "multipart/form-data", i <= 5 ? 200 : 429);
        }
        check("POST", BASE + "8/send", "application/json", 200);
        check("POST", BASE + "8/read", null, 200);
        assertThat(counts).containsEntry("rate-limit:messages:attachment:user:7", 11L)
                .containsEntry("rate-limit:write:user:user:7", 11L)
                .containsEntry("rate-limit:upload:user:user:7", 6L);
    }
}
