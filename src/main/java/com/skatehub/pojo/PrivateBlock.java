package com.skatehub.pojo;

import com.skatehub.pojo.message.PrivateMessageTime;
import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

import java.time.LocalDateTime;

@Getter
@Setter
@Entity
@Table(name = "tb_private_block", uniqueConstraints = {
        @UniqueConstraint(columnNames = {"owner_key", "target_key"})
})
public class PrivateBlock {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long blockId;

    @Column(name = "owner_key", nullable = false)
    private Long ownerKey;

    @Column(name = "target_key", nullable = false)
    private Long targetKey;

    @Column(nullable = false)
    private LocalDateTime createTime;

    @PrePersist
    public void prePersist() {
        if (createTime == null) createTime = PrivateMessageTime.now();
    }
}
