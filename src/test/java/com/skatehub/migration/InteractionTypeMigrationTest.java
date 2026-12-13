package com.skatehub.migration;

import com.skatehub.pojo.Interaction;
import jakarta.persistence.Column;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.sql.DriverManager;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class InteractionTypeMigrationTest {
    @Test
    void widensExistingColumnAndKeepsInteractionRows() throws Exception {
        String resource = "/db/migration/V15__widen_interaction_type.sql";
        try (var sql = getClass().getResourceAsStream(resource);
             var connection = DriverManager.getConnection("jdbc:h2:mem:interaction_v15;MODE=MySQL");
             var statement = connection.createStatement()) {
            assertNotNull(sql);
            statement.execute("CREATE TABLE tb_interaction (type VARCHAR(10) NOT NULL)");
            statement.execute("INSERT INTO tb_interaction (type) VALUES ('LIKE')");
            statement.execute(new String(sql.readAllBytes(), StandardCharsets.UTF_8));
            statement.execute("INSERT INTO tb_interaction (type) VALUES ('WATCH_LATER')");
            try (var result = statement.executeQuery("SELECT COUNT(*) FROM tb_interaction WHERE type IN ('LIKE', 'WATCH_LATER')")) {
                assertTrue(result.next());
                assertEquals(2, result.getInt(1));
            }
            try (var columns = connection.getMetaData().getColumns(null, null, "TB_INTERACTION", "TYPE")) {
                assertTrue(columns.next());
                assertEquals(Interaction.class.getDeclaredField("type").getAnnotation(Column.class).length(),
                        columns.getInt("COLUMN_SIZE"));
                assertEquals("NO", columns.getString("IS_NULLABLE"));
            }
        }
    }
}
