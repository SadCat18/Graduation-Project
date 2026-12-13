package com.skatehub.pojo.message;

import com.fasterxml.jackson.databind.annotation.JsonSerialize;
import lombok.Builder;
import lombok.Data;

import java.time.LocalDateTime;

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
    private String readStatus;
    private String status;
    @JsonSerialize(using = PrivateMessageTime.class)
    private LocalDateTime createTime;
}
