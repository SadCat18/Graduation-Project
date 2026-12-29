package com.skatehub.pojo;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

@Getter
@Setter
@Entity
@Table(name = "tb_private_quick_reply")
public class PrivateQuickReply {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long replyId;

    @Column(name = "owner_key", nullable = false)
    private Long ownerKey;

    @Column(nullable = false, length = 24)
    private String shortcut;

    @Column(nullable = false, length = 500)
    private String content;

    @Column(nullable = false)
    private int sortOrder;
}
