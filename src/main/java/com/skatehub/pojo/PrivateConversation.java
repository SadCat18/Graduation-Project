package com.skatehub.pojo;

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
@Table(name = "tb_private_conversation",
        uniqueConstraints = @UniqueConstraint(name = "uk_private_conversation_pair", columnNames = {"user_a_id", "user_b_id"}))
public class PrivateConversation {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long conversationId;

    @Column(name = "user_a_id", nullable = false)
    private Long userAId;

    @Column(name = "user_b_id", nullable = false)
    private Long userBId;

    @Column(name = "last_message_id")
    private Long lastMessageId;

    @Column(name = "last_message_content", length = 200)
    private String lastMessageContent;

    @Column(name = "last_message_time")
    @JdbcTypeCode(SqlTypes.LOCAL_DATE_TIME)
    @JsonSerialize(using = PrivateMessageTime.class)
    private LocalDateTime lastMessageTime;

    @Column(name = "create_time")
    @JdbcTypeCode(SqlTypes.LOCAL_DATE_TIME)
    @JsonSerialize(using = PrivateMessageTime.class)
    private LocalDateTime createTime;

    @Column(name = "update_time")
    @JdbcTypeCode(SqlTypes.LOCAL_DATE_TIME)
    @JsonSerialize(using = PrivateMessageTime.class)
    private LocalDateTime updateTime;

    @PrePersist
    public void prePersist() {
        LocalDateTime now = PrivateMessageTime.now();
        if (createTime == null) {
            createTime = now;
        }
        if (updateTime == null) {
            updateTime = now;
        }
    }

    @PreUpdate
    public void preUpdate() {
        updateTime = PrivateMessageTime.now();
    }
}
