package com.skatehub.pojo;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

@Entity
@Getter
@Setter
@Table(name = "tb_private_sticker", uniqueConstraints = {
        @UniqueConstraint(columnNames = {"owner_key", "slot_index"}),
        @UniqueConstraint(columnNames = {"owner_key", "content_hash"})
})
public class PrivateSticker {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long stickerId;
    @Column(name = "owner_key", nullable = false)
    private long ownerKey;
    @Column(name = "slot_index", nullable = false)
    private int slotIndex;
    @Column(nullable = false, length = 36)
    private String storageKey;
    @Column(nullable = false, length = 32)
    private String contentType;
    @Column(nullable = false)
    private long byteSize;
    @Column(name = "content_hash", nullable = false, length = 64)
    private String contentHash;
    @Column(name = "sort_order", nullable = false)
    private long sortOrder;
    @Column(length = 32)
    private String label;
}
