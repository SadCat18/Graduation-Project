package com.skatehub.service;

import com.skatehub.dao.ActivityRepository;
import com.skatehub.dao.CommentRepository;
import com.skatehub.dao.InteractionRepository;
import com.skatehub.dao.MessageRepository;
import com.skatehub.dao.PostRepository;
import com.skatehub.dao.UserRepository;
import com.skatehub.pojo.Comment;
import com.skatehub.pojo.Message;
import com.skatehub.pojo.Post;
import com.skatehub.util.CurrentUser;
import com.skatehub.util.PasswordPolicy;
import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class CommunityNotificationLinkTest {
    private final MessageRepository messages = mock(MessageRepository.class);
    private final CommentRepository comments = mock(CommentRepository.class);
    private final PostRepository posts = mock(PostRepository.class);
    private final UserService service = new UserService(mock(UserRepository.class), messages, posts,
            mock(ActivityRepository.class), mock(InteractionRepository.class), comments, mock(PasswordEncoder.class),
            mock(UserGrowthService.class), mock(PasswordPolicy.class));
    private final CurrentUser current = new CurrentUser(3L, "USER", "boarder");

    @Test
    void linksToTheExactReplyAndSuppressesLinksForMissingCommentsOrThreads() {
        when(messages.findByUserIdAndMsgTypeOrderByCreateTimeDesc(3L, "COMMENT")).thenReturn(List.of(
                message("COMMENT", "COMMENT", 11L), message("COMMENT", "COMMENT", 12L),
                message("COMMENT", "COMMENT", 13L), message("COMMENT", "POST", 7L)));
        when(comments.findAllById(List.of(11L, 12L, 13L))).thenReturn(List.of(comment(11, 26), comment(13, 29)));
        Post active = new Post();
        active.setPostId(26L);
        when(posts.findAllById(List.of(26L, 29L))).thenReturn(List.of(active));
        var result = service.myNotifications(current, "all", "COMMENT");
        assertThat(result.get(0)).containsEntry("jumpPath", "/community/post/26#comment-11");
        assertThat(result.get(1)).containsEntry("jumpPath", null);
        assertThat(result.get(2)).containsEntry("jumpPath", null);
        assertThat(result.get(3)).containsEntry("jumpPath", "/community/post/7");
        verify(comments).findAllById(List.of(11L, 12L, 13L));
    }

    @Test
    void followCanBeFilteredAndGoesToProfileInsteadOfADeadEnd() {
        when(messages.findByUserIdAndIsReadAndMsgTypeOrderByCreateTimeDesc(3L, "0", "FOLLOW"))
                .thenReturn(List.of(message("FOLLOW", "USER", 9L)));
        assertThat(service.myNotifications(current, "0", "FOLLOW").get(0))
                .containsEntry("msgTypeLabel", "关注").containsEntry("jumpPath", "/users/9");
    }

    @Test
    void activityNotificationGoesToTheSpecificEventWhenKnown() {
        when(messages.findByUserIdAndMsgTypeOrderByCreateTimeDesc(3L, "ACTIVITY"))
                .thenReturn(List.of(message("ACTIVITY", "ACTIVITY", 26L), message("ACTIVITY", "ACTIVITY", null)));
        var result = service.myNotifications(current, "all", "ACTIVITY");
        assertThat(result.get(0)).containsEntry("jumpPath", "/activities/26");
        assertThat(result.get(1)).containsEntry("jumpPath", "/activities");
    }

    private Message message(String kind, String target, Long id) {
        Message m = new Message();
        m.setMsgType(kind);
        m.setTargetType(target);
        m.setTargetId(id);
        return m;
    }

    private Comment comment(long id, long postId) {
        Comment c = new Comment();
        c.setCommentId(id);
        c.setPostId(postId);
        return c;
    }
}
