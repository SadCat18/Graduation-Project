ALTER TABLE tb_user ADD COLUMN managed_admin_id BIGINT NULL;
CREATE UNIQUE INDEX uk_user_managed_admin ON tb_user(managed_admin_id);
ALTER TABLE tb_user ADD CONSTRAINT fk_user_managed_admin FOREIGN KEY (managed_admin_id) REFERENCES tb_admin(admin_id);
ALTER TABLE tb_admin ADD COLUMN token_version INT NOT NULL DEFAULT 0;
