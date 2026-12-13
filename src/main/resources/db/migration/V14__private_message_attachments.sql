ALTER TABLE tb_private_message
    ADD COLUMN attachment_key VARCHAR(36) NULL;

ALTER TABLE tb_private_message
    ADD COLUMN attachment_name VARCHAR(150) NULL;

ALTER TABLE tb_private_message
    ADD COLUMN attachment_type VARCHAR(100) NULL;

ALTER TABLE tb_private_message
    ADD COLUMN attachment_size BIGINT NULL;
