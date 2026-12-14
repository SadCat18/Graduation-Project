ALTER TABLE tb_private_message ADD COLUMN voice_listened BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE tb_private_message ADD COLUMN thumbnail_key VARCHAR(36) NULL;
ALTER TABLE tb_private_message ADD COLUMN thumbnail_size BIGINT NULL;

-- Only legacy read voice messages lack a separate playback signal.
UPDATE tb_private_message SET voice_listened = TRUE
WHERE message_type = 'voice' AND read_status = '1';
