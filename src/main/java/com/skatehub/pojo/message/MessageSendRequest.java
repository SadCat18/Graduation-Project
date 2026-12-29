package com.skatehub.pojo.message;

import jakarta.validation.constraints.Size;
import lombok.Data;

import java.util.List;
import java.util.Map;

@Data
public class MessageSendRequest {

    @Size(max = 1000, message = "私信内容长度不能超过 1000")
    private String content;

    private Long replyToMessageId;

    // Optional rich message extensions: text (default), sticker, card, forward
    @Size(max = 20, message = "消息类型长度不合法")
    private String messageType;

    private Map<String, Object> payload;

    // For merged forward (messageType = "forward"): strict server-side verification against source conversation
    private Long sourceConversationId;

    private List<Long> forwardMessageIds;
}
