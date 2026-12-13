package com.skatehub.pojo.message;

import com.fasterxml.jackson.databind.annotation.JsonSerialize;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@Builder
public class PrivateConversationView {

    private Long conversationId;
    private Long otherUserId;
    private String otherRole;
    private String otherUsername;
    private String otherAvatar;
    private String lastMessageContent;
    @JsonSerialize(using = PrivateMessageTime.class)
    private LocalDateTime lastMessageTime;
    private long unreadCount;
}
