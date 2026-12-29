CREATE TABLE IF NOT EXISTS tb_private_conversation_pref (
  pref_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  conversation_id BIGINT NOT NULL,
  owner_key BIGINT NOT NULL,
  pinned_at DATETIME NULL,
  muted TINYINT(1) NOT NULL DEFAULT 0,
  manual_unread TINYINT(1) NOT NULL DEFAULT 0,
  hidden_before_message_id BIGINT NOT NULL DEFAULT 0,
  remark_name VARCHAR(40) NULL,
  group_tag VARCHAR(24) NULL,
  UNIQUE KEY uk_conv_pref_owner (conversation_id, owner_key),
  KEY idx_conv_pref_owner (owner_key, pinned_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tb_private_message_reaction (
  reaction_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  conversation_id BIGINT NOT NULL,
  message_id BIGINT NOT NULL,
  user_key BIGINT NOT NULL,
  emoji VARCHAR(16) NOT NULL,
  create_time DATETIME NOT NULL,
  UNIQUE KEY uk_pm_reaction_msg_user (message_id, user_key),
  KEY idx_pm_reaction_conv_msg (conversation_id, message_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tb_private_message_star (
  star_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  owner_key BIGINT NOT NULL,
  conversation_id BIGINT NOT NULL,
  message_id BIGINT NOT NULL,
  create_time DATETIME NOT NULL,
  UNIQUE KEY uk_pm_star_owner_msg (owner_key, message_id),
  KEY idx_pm_star_owner_time (owner_key, create_time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tb_private_quick_reply (
  reply_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  owner_key BIGINT NOT NULL,
  shortcut VARCHAR(24) NOT NULL,
  content VARCHAR(500) NOT NULL,
  sort_order INT NOT NULL DEFAULT 0,
  KEY idx_pm_quick_owner (owner_key, sort_order)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
