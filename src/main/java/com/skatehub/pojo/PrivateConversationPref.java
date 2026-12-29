package com.skatehub.pojo;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDateTime;

@Getter
@Setter
@Entity
@Table(name = "tb_private_conversation_pref", uniqueConstraints = {
        @UniqueConstraint(columnNames = {"conversation_id", "owner_key"})
})
public class PrivateConversationPref {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long prefId;

    @Column(name = "conversation_id", nullable = false)
    private Long conversationId;

    @Column(name = "owner_key", nullable = false)
    private Long ownerKey;

    private LocalDateTime pinnedAt;

    @Column(nullable = false)
    private boolean muted;

    @Column(nullable = false)
    private boolean manualUnread;

    @Column(nullable = false)
    private long hiddenBeforeMessageId;

    @Column(length = 40)
    private String remarkName;

    @Column(length = 24)
    private String groupTag;
}
