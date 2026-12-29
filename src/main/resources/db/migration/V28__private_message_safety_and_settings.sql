CREATE TABLE IF NOT EXISTS tb_private_block (
  block_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  owner_key BIGINT NOT NULL,
  target_key BIGINT NOT NULL,
  create_time DATETIME NOT NULL,
  UNIQUE KEY uk_pm_block_pair (owner_key, target_key),
  KEY idx_pm_block_target (target_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tb_private_user_setting (
  owner_key BIGINT NOT NULL PRIMARY KEY,
  allow_stranger_mode VARCHAR(20) NOT NULL DEFAULT 'LIMITED',
  nudge_suffix VARCHAR(32) NOT NULL DEFAULT '的滑板',
  desktop_notify TINYINT(1) NOT NULL DEFAULT 1,
  in_app_banner TINYINT(1) NOT NULL DEFAULT 1,
  sound_enabled TINYINT(1) NOT NULL DEFAULT 0,
  chat_theme VARCHAR(24) NOT NULL DEFAULT 'clean'
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
