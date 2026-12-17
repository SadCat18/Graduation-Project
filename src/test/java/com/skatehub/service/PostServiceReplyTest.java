package com.skatehub.service;

import com.skatehub.dao.CommentRepository;
import com.skatehub.dao.InteractionRepository;
import com.skatehub.dao.PostRepository;
import com.skatehub.dao.SkateEquipmentRepository;
import com.skatehub.dao.UserRepository;
import com.skatehub.pojo.Comment;
import com.skatehub.pojo.Post;
import com.skatehub.pojo.User;
import com.skatehub.pojo.comment.CommentCreateRequest;
import com.skatehub.util.BizException;
import com.skatehub.util.CurrentUser;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.ArgumentCaptor;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.ApplicationEventPublisher;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class PostServiceReplyTest {

    @Mock private PostRepository postRepository;
    @Mock private CommentRepository commentRepository;
    @Mock private UserRepository userRepository;
    @Mock private SkateEquipmentRepository equipmentRepository;
    @Mock private InteractionRepository interactionRepository;
    @Mock private MessageNotifyService messageNotifyService;
    @Mock private UserGrowthService userGrowthService;
    @Mock private ApplicationEventPublisher eventPublisher;
    @Mock private ModerationRuleService moderationRuleService;

    private PostService postService;
    private CurrentUser currentUser;

    @BeforeEach
    void setUp() {
        postService = new PostService(postRepository, commentRepository, userRepository, equipmentRepository, interactionRepository,
                messageNotifyService, userGrowthService, eventPublisher, moderationRuleService);
        currentUser = new CurrentUser(2L, "USER", "reply-user");
    }

    @Test
    void commentsReturnsRootCommentsWithNestedReplies() {
        Comment root = comment(10L, 7L, 1L, 0L, null, "动作很稳");
        Comment reply = comment(11L, 7L, 2L, 10L, 1L, "回复 @owner：肩线很关键");
        User owner = user(1L, "owner");
        User replier = user(2L, "replier");
        when(postRepository.findById(7L)).thenReturn(Optional.of(post(7L, 1L)));
        when(commentRepository.findByPostIdAndParentIdOrderByCreateTimeAsc(7L, 0L)).thenReturn(List.of(root));
        when(commentRepository.findByPostIdAndParentIdNotOrderByCreateTimeAsc(7L, 0L)).thenReturn(List.of(reply));
        when(userRepository.findById(1L)).thenReturn(Optional.of(owner));
        when(userRepository.findById(2L)).thenReturn(Optional.of(replier));

        List<Map<String, Object>> result = postService.comments(7L);

        assertThat(result).hasSize(1);
        assertThat(result.get(0)).containsEntry("commentId", 10L);
        List<?> replies = (List<?>) result.get(0).get("replies");
        assertThat(replies).hasSize(1);
        @SuppressWarnings("unchecked")
        Map<String, Object> replyRow = (Map<String, Object>) replies.get(0);
        assertThat(replyRow).containsEntry("commentId", 11L)
                .containsEntry("replyToUserId", 1L)
                .containsEntry("replyToUsername", "owner");
    }

    @Test
    void addReplyStoresParentAndReplyTargetThenNotifiesParentAuthor() {
        Post post = post(7L, 1L);
        Comment parent = comment(10L, 7L, 1L, 0L, null, "动作很稳");
        CommentCreateRequest request = new CommentCreateRequest();
        request.setParentId(10L);
        request.setReplyToUserId(1L);
        request.setContent("我也这么练");
        when(postRepository.findById(7L)).thenReturn(Optional.of(post));
        when(commentRepository.findById(10L)).thenReturn(Optional.of(parent));
        when(commentRepository.save(any(Comment.class))).thenAnswer(invocation -> {
            Comment saved = invocation.getArgument(0);
            saved.setCommentId(12L);
            return saved;
        });

        Comment saved = postService.addComment(currentUser, 7L, request);

        assertThat(saved.getParentId()).isEqualTo(10L);
        assertThat(saved.getReplyToUserId()).isEqualTo(1L);
        assertThat(saved.getReplyToCommentId()).isEqualTo(10L);
        verify(userGrowthService).grantExp(2L, "COMMENT_REPLY", "COMMENT", 12L, 2);
        verify(messageNotifyService).send(1L, "COMMENT", "你的评论收到回复：我也这么练", "COMMENT", 12L);
    }

    @Test
    void rootCommentUsesRootGrowthActionAndPostAuthorNotification() {
        Post post = post(7L, 1L);
        CommentCreateRequest request = new CommentCreateRequest();
        request.setContent("前排支持");
        request.setParentId(0L);
        when(postRepository.findById(7L)).thenReturn(Optional.of(post));
        when(commentRepository.save(any(Comment.class))).thenAnswer(invocation -> {
            Comment saved = invocation.getArgument(0);
            saved.setCommentId(13L);
            return saved;
        });

        postService.addComment(currentUser, 7L, request);

        verify(userGrowthService).grantExp(2L, "COMMENT_CREATE", "COMMENT", 13L, 3);
        verify(messageNotifyService).send(1L, "COMMENT", "你的帖子收到新评论：ollie 练习", "COMMENT", 13L);
    }

    @Test
    void nestedReplyNotifiesTheSelectedAuthorAndNotTheThreadStarter() {
        stubThread();
        var request = nestedReply(11L, "这套轮子在粗地好用吗？");
        var result = postService.addComment(currentUser, 7L, request);
        assertThat(result.getParentId()).isEqualTo(10L);
        assertThat(result.getReplyToCommentId()).isEqualTo(11L);
        assertThat(result.getReplyToUserId()).isEqualTo(3L);
        assertThat(result.getContent()).isEqualTo("这套轮子在粗地好用吗？");
        verify(messageNotifyService).send(3L, "COMMENT", "你的评论收到回复：这套轮子在粗地好用吗？", "COMMENT", 12L);
        verifyNoMoreInteractions(messageNotifyService);
    }

    @Test
    void directReplyToLegacyDeepCommentStillAppearsUnderItsOriginalRoot() {
        stubThread();
        var request = nestedReply(null, "谢谢补充！");
        request.setParentId(11L);
        var reply = postService.addComment(currentUser, 7L, request);
        assertThat(reply.getParentId()).isEqualTo(10L);
        assertThat(reply.getReplyToCommentId()).isEqualTo(11L);
        assertThat(reply.getReplyToUserId()).isEqualTo(3L);
    }

    @Test
    void staleOrDifferentThreadTargetDoesNotSaveOrNotify() {
        when(postRepository.findById(7L)).thenReturn(Optional.of(post(7L, 1L)));
        when(commentRepository.findById(10L)).thenReturn(Optional.of(comment(10L, 7L, 1L, 0L, null, "开楼")));
        when(commentRepository.findById(11L)).thenReturn(Optional.of(comment(11L, 7L, 3L, 0L, null, "另一条评论")));
        assertThatThrownBy(() -> postService.addComment(currentUser, 7L, nestedReply(11L, "谢谢补充！")))
                .isInstanceOf(BizException.class).hasMessageContaining("回复对象");
        assertThatThrownBy(() -> postService.addComment(currentUser, 7L, nestedReply(51L, "谢谢补充！")))
                .isInstanceOf(BizException.class).hasMessageContaining("回复对象");
        verify(commentRepository, never()).save(any(Comment.class));
        verifyNoMoreInteractions(messageNotifyService);
    }

    @Test
    void exactFiveHundredLimitSavesWholeReplyAndBoundsNotificationWithoutBreakingEmoji() {
        stubThread();
        String text = "字".repeat(189) + "🛹" + "文".repeat(309);
        assertThat(text).hasSize(500);
        Comment result = postService.addComment(currentUser, 7L, nestedReply(11L, text));
        var notification = ArgumentCaptor.forClass(String.class);
        verify(messageNotifyService).send(eq(3L), eq("COMMENT"), notification.capture(), eq("COMMENT"), eq(12L));
        assertThat(notification.getValue()).isEqualTo("你的评论收到回复：" + "字".repeat(189) + "…");
        assertThat(result.getContent()).isEqualTo(text);
        assertThatThrownBy(() -> postService.addComment(currentUser, 7L, nestedReply(11L, text + "字")))
                .isInstanceOf(BizException.class).hasMessageContaining("500");
        verify(commentRepository).save(any(Comment.class));
        verifyNoMoreInteractions(messageNotifyService);
    }

    private void stubThread() {
        when(postRepository.findById(7L)).thenReturn(Optional.of(post(7L, 1L)));
        when(commentRepository.findById(10L)).thenReturn(Optional.of(comment(10L, 7L, 1L, 0L, null, "开楼")));
        when(commentRepository.findById(11L)).thenReturn(Optional.of(comment(11L, 7L, 3L, 10L, 1L, "跟贴")));
        when(commentRepository.save(any(Comment.class))).thenAnswer(invocation -> {
            Comment saved = invocation.getArgument(0);
            saved.setCommentId(12L);
            return saved;
        });
    }

    private CommentCreateRequest nestedReply(Long commentId, String content) {
        var request = new CommentCreateRequest();
        request.setParentId(10L);
        request.setReplyToCommentId(commentId);
        request.setContent(content);
        return request;
    }

    @Test
    void commentLikeTogglesCommentInteractionAndUpdatesLikeCount() {
        Comment comment = comment(10L, 7L, 1L, 0L, null, "动作很稳");
        when(commentRepository.findById(10L)).thenReturn(Optional.of(comment));
        when(interactionRepository.findByUserIdAndTargetTypeAndTargetIdAndType(2L, "COMMENT", 10L, "LIKE"))
                .thenReturn(Optional.empty());
        when(interactionRepository.countByTargetTypeAndTargetIdAndType("COMMENT", 10L, "LIKE")).thenReturn(1L);

        Map<String, Object> result = postService.toggleCommentLike(currentUser, 10L);

        assertThat(result).containsEntry("active", true).containsEntry("likeCount", 1L);
        assertThat(comment.getLikeCount()).isEqualTo(1);
        verify(commentRepository).save(comment);
    }

    private Comment comment(Long id, Long postId, Long userId, Long parentId, Long replyToUserId, String content) {
        Comment comment = new Comment();
        comment.setCommentId(id);
        comment.setPostId(postId);
        comment.setUserId(userId);
        comment.setParentId(parentId);
        comment.setReplyToUserId(replyToUserId);
        comment.setContent(content);
        comment.setCreateTime(LocalDateTime.parse("2026-06-27T10:00:00"));
        return comment;
    }

    private Post post(Long id, Long userId) {
        Post post = new Post();
        post.setPostId(id);
        post.setUserId(userId);
        post.setTitle("ollie 练习");
        return post;
    }

    private User user(Long id, String username) {
        User user = new User();
        user.setUserId(id);
        user.setUsername(username);
        return user;
    }
}
