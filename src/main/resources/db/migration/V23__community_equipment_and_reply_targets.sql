-- Stable equipment-knowledge links; old posts stay unlinked.
ALTER TABLE tb_post ADD COLUMN equipment_id BIGINT NULL;
CREATE INDEX idx_post_equipment_created ON tb_post (equipment_id, create_time, post_id);

-- Keep the existing root-comment grouping and record the exact reply target separately.
ALTER TABLE tb_comment ADD COLUMN reply_to_comment_id BIGINT NULL;
