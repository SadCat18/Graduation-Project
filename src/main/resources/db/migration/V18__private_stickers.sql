CREATE TABLE tb_private_sticker (
    sticker_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    owner_key BIGINT NOT NULL,
    slot_index INT NOT NULL,
    storage_key VARCHAR(36) NOT NULL,
    content_type VARCHAR(32) NOT NULL,
    byte_size BIGINT NOT NULL,
    content_hash VARCHAR(64) NOT NULL,
    CONSTRAINT uk_sticker_slot UNIQUE (owner_key, slot_index),
    CONSTRAINT uk_sticker_hash UNIQUE (owner_key, content_hash)
);
