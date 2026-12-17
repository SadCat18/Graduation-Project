CREATE TABLE tb_gear_update_proposal (
    id BIGINT PRIMARY KEY AUTO_INCREMENT,
    dedupe_key CHAR(64) NOT NULL,
    origin VARCHAR(20) NOT NULL,
    kind VARCHAR(20) NOT NULL,
    status VARCHAR(20) NOT NULL,
    contributor_id BIGINT,
    feed_key VARCHAR(120),
    external_key VARCHAR(200),
    target_product_key VARCHAR(200),
    target_equipment_id BIGINT,
    title VARCHAR(120) NOT NULL,
    details TEXT NOT NULL,
    source_url VARCHAR(1024) NOT NULL,
    observed_date DATE NOT NULL,
    draft_dataset MEDIUMTEXT,
    created_at TIMESTAMP(6) NOT NULL,
    reviewed_at TIMESTAMP(6),
    reviewer_id BIGINT,
    review_note VARCHAR(500),
    published_catalog_version VARCHAR(64),
    published_equipment_id BIGINT,
    published_changes MEDIUMTEXT,
    UNIQUE KEY uk_gear_update_dedupe (dedupe_key),
    KEY idx_gear_update_contributor (contributor_id, created_at, id),
    KEY idx_gear_update_status (status, created_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

ALTER TABLE tb_skate_equipment
    ADD COLUMN reference_url VARCHAR(1024);

ALTER TABLE tb_skate_equipment
    ADD COLUMN reference_observed_date DATE;
