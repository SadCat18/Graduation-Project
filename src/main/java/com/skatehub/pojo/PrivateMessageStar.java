package com.skatehub.pojo;

import com.skatehub.pojo.message.PrivateMessageTime;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDateTime;

@Getter
@Setter
@Entity
@Table(name = "tb_private_message_star", uniqueConstraints = {
        @UniqueConstraint(columnNames = {"owner_key", "message_id"})
})
public class PrivateMessageStar {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long starId;

    @Column(name = "owner_key", nullable = false)
    private Long ownerKey;

    @Column(name = "conversation_id", nullable = false)
    private Long conversationId;

    @Column(name = "message_id", nullable = false)
    private Long messageId;

    @Column(nullable = false)
    private LocalDateTime createTime;

    @PrePersist
    public void prePersist() {
        if (createTime == null) createTime = PrivateMessageTime.now();
    }
}
