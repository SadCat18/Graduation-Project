package com.skatehub.pojo.message;

import com.fasterxml.jackson.annotation.JsonInclude;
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

    @JsonInclude(JsonInclude.Include.NON_NULL)
    private Boolean pinned;
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private Boolean muted;
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private Boolean manualUnread;
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private String remarkName;
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private String groupTag;
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private String lastMessageType;
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private String otherSkateStyle;
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private Boolean blockedByMe;
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private Boolean mutualFollow;
}
