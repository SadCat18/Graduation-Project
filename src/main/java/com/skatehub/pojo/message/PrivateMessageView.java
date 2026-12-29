package com.skatehub.pojo.message;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.annotation.JsonSerialize;
import com.skatehub.pojo.message.PrivateMessageUpgradeDtos.ReactionSummary;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

@Data
@Builder
public class PrivateMessageView {

    private Long messageId;
    private Long conversationId;
    private Long senderId;
    private Long receiverId;
    private String senderRole;
    private String receiverRole;
    private boolean mine;
    private String messageType;
    private String content;
    private PrivateAttachmentView attachment;
    private Reply replyTo;

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record Reply(boolean available, Long messageId, Boolean mine, String messageType, String preview) {}

    @JsonInclude(JsonInclude.Include.NON_NULL)
    private Boolean voiceListened;
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private Boolean hasThumbnail;

    @JsonInclude(JsonInclude.Include.NON_NULL)
    private Map<String, Object> payload;
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private List<ReactionSummary> reactions;
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private Boolean starred;

    private String readStatus;
    private String status;
    @JsonSerialize(using = PrivateMessageTime.class)
    private LocalDateTime createTime;
}
