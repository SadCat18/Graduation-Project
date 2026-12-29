package com.skatehub.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.skatehub.config.RateLimitProperties;
import com.skatehub.dao.CommentRepository;
import com.skatehub.dao.InteractionRepository;
import com.skatehub.dao.PostRepository;
import com.skatehub.dao.SkateEquipmentRepository;
import com.skatehub.dao.UserRepository;
import com.skatehub.pojo.Comment;
import com.skatehub.pojo.Interaction;
import com.skatehub.service.MessageNotifyService;
import com.skatehub.service.ModerationRuleService;
import com.skatehub.service.PostService;
import com.skatehub.service.RateLimitService;
import com.skatehub.service.UserGrowthService;
import com.skatehub.util.CurrentUser;
import com.skatehub.util.RateLimitFilter;
import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

class ReviewFixesRegressionTest {

    @Test
    void loginBodyExceeding8KiBReturns413WithoutBufferingUnboundedHeap() throws Exception {
        var props = new RateLimitProperties();
        props.setEnabled(true);
        props.setLoginIpPerMinute(10);
        props.setLoginAccountPerFiveMinutes(10);
        var redis = mock(StringRedisTemplate.class);
        @SuppressWarnings("unchecked")
        ValueOperations<String, String> values = mock(ValueOperations.class);
        Map<String, Long> counts = new HashMap<>();
        when(redis.opsForValue()).thenReturn(values);
        when(values.increment(anyString())).thenAnswer(i -> counts.merge(i.getArgument(0), 1L, Long::sum));
        var filter = new RateLimitFilter(new RateLimitService(redis, props), props, new ObjectMapper());

        var req = new MockHttpServletRequest("POST", "/api/auth/login/user");
        req.setRemoteAddr("198.51.100.9");
        req.setContentType("application/json");
        req.setContent(("{\"account\":\"" + "a".repeat(9000) + "\"}").getBytes(StandardCharsets.UTF_8));
        var res = new MockHttpServletResponse();
        var chainCalls = new AtomicInteger();
        filter.doFilter(req, res, (r, s) -> chainCalls.incrementAndGet());

        assertThat(res.getStatus()).isEqualTo(413);
        assertThat(chainCalls.get()).isZero();
    }

    @Test
    void ipLimitBlocksBeforeReadingLoginBody() throws Exception {
        var props = new RateLimitProperties();
        props.setEnabled(true);
        props.setLoginIpPerMinute(1);
        props.setLoginAccountPerFiveMinutes(10);
        var redis = mock(StringRedisTemplate.class);
        @SuppressWarnings("unchecked")
        ValueOperations<String, String> values = mock(ValueOperations.class);
        Map<String, Long> counts = new HashMap<>();
        when(redis.opsForValue()).thenReturn(values);
        when(values.increment(anyString())).thenAnswer(i -> counts.merge(i.getArgument(0), 1L, Long::sum));
        var filter = new RateLimitFilter(new RateLimitService(redis, props), props, new ObjectMapper());

        for (int i = 0; i < 2; i++) {
            var req = new MockHttpServletRequest("POST", "/api/auth/login/user");
            req.setRemoteAddr("198.51.100.11");
            req.setContentType("application/json");
            req.setContent("{\"account\":\"victim\"}".getBytes(StandardCharsets.UTF_8));
            var res = new MockHttpServletResponse();
            filter.doFilter(req, res, (r, s) -> {});
            if (i == 1) {
                assertThat(res.getStatus()).isEqualTo(429);
            }
        }
        // Account key was only incremented on the first (allowed-by-IP) request, never after IP blocked.
        assertThat(counts.get("rate-limit:login:account:victim")).isEqualTo(1L);
    }

    @Test
    void unlikeCommentIsIdempotentAndNeverInsertsLike() {
        var posts = mock(PostRepository.class);
        var comments = mock(CommentRepository.class);
        var users = mock(UserRepository.class);
        var equips = mock(SkateEquipmentRepository.class);
        var interactions = mock(InteractionRepository.class);
        var svc = new PostService(posts, comments, users, equips, interactions,
                mock(MessageNotifyService.class), mock(UserGrowthService.class),
                mock(ApplicationEventPublisher.class), mock(ModerationRuleService.class));

        Comment c = new Comment();
        c.setCommentId(55L);
        c.setLikeCount(0);
        when(comments.findById(55L)).thenReturn(Optional.of(c));
        when(interactions.findByUserIdAndTargetTypeAndTargetIdAndType(7L, "COMMENT", 55L, "LIKE"))
                .thenReturn(Optional.empty());
        when(interactions.countByTargetTypeAndTargetIdAndType("COMMENT", 55L, "LIKE")).thenReturn(0L);

        Map<String, Object> out = svc.unlikeComment(new CurrentUser(7L, "USER", "u7"), 55L);
        assertThat(out).containsEntry("active", false).containsEntry("likeCount", 0L);
        verify(interactions, never()).save(any(Interaction.class));
    }
}
