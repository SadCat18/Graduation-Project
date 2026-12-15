-- MySQL 8 executes the charset clauses; H2 MySQL mode ignores versioned comments.
ALTER TABLE tb_private_message
    MODIFY COLUMN content VARCHAR(1000) /*!80000 CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci */ NOT NULL;

ALTER TABLE tb_private_conversation
    MODIFY COLUMN last_message_content VARCHAR(200) /*!80000 CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci */ NULL DEFAULT NULL;
