ALTER TABLE tb_private_message ADD COLUMN payload_json TEXT NULL;
CREATE INDEX idx_pm_conv_type_id ON tb_private_message (conversation_id, message_type, message_id);

ALTER TABLE tb_private_sticker ADD COLUMN sort_order BIGINT NOT NULL DEFAULT 0;
ALTER TABLE tb_private_sticker ADD COLUMN label VARCHAR(32) NULL;
