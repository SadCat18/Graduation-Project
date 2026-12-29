package com.skatehub.pojo;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.databind.annotation.JsonSerialize;
import com.skatehub.pojo.message.PrivateMessageTime;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDateTime;

@Getter
@Setter
@Entity
@Table(name = "tb_private_message")
public class PrivateMessage {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long messageId;

    @Column(nullable = false)
    private Long conversationId;

    private Long replyToMessageId;

    @Column(nullable = false)
    private Long senderId;

    @Column(nullable = false)
    private Long receiverId;

    @Column(length = 20)
    private String messageType = "text";

    @Column(nullable = false, length = 1000)
    private String content;

    @Column(name = "payload_json", columnDefinition = "TEXT")
    private String payloadJson;

    @Column(length = 1)
    private String readStatus = "0";

    @Column(length = 20)
    private String status = "NORMAL";

    @JdbcTypeCode(SqlTypes.LOCAL_DATE_TIME)
    @JsonSerialize(using = PrivateMessageTime.class)
    private LocalDateTime createTime;

    @JsonIgnore
    @Column(length = 36)
    private String attachmentKey;

    @Column(length = 150)
    private String attachmentName;

    @Column(length = 100)
    private String attachmentType;

    private Long attachmentSize;

    @JsonIgnore
    @Column(nullable = false)
    private boolean voiceListened;

    @JsonIgnore
    @Column(length = 36)
    private String thumbnailKey;

    @JsonIgnore
    private Long thumbnailSize;

    @PrePersist
    public void prePersist() {
        if (messageType == null) {
            messageType = "text";
        }
        if (readStatus == null) {
            readStatus = "0";
        }
        if (status == null) {
            status = "NORMAL";
        }
        if (createTime == null) {
            createTime = PrivateMessageTime.now();
        }
    }
}
