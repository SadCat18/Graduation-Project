package com.skatehub.pojo;

import com.skatehub.pojo.message.PrivateMessageTime;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDateTime;

@Getter
@Setter
@Entity
@Table(name = "tb_private_message_reaction", uniqueConstraints = {
        @UniqueConstraint(columnNames = {"message_id", "user_key"})
})
public class PrivateMessageReaction {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long reactionId;

    @Column(name = "conversation_id", nullable = false)
    private Long conversationId;

    @Column(name = "message_id", nullable = false)
    private Long messageId;

    @Column(name = "user_key", nullable = false)
    private Long userKey;

    @Column(nullable = false, length = 16)
    private String emoji;

    @Column(nullable = false)
    private LocalDateTime createTime;

    @PrePersist
    public void prePersist() {
        if (createTime == null) createTime = PrivateMessageTime.now();
    }
}
