package db.migration;

import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;

import java.sql.Connection;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Locale;

public class V25__restore_user_and_activity_columns extends BaseJavaMigration {

    @Override
    public void migrate(Context context) throws SQLException {
        Connection db = context.getConnection();
        // MySQL DDL commits implicitly. Validate both tables before the first ALTER.
        var changes = new ArrayList<String>();
        for (String column : new String[]{"exp", "token_version"}) {
            if (missing(db, "tb_user", column, false)) {
                changes.add("ALTER TABLE tb_user ADD COLUMN " + column + " INT NOT NULL DEFAULT 0");
            }
        }
        if (missing(db, "tb_activity", "place_id", true)) {
            changes.add("ALTER TABLE tb_activity ADD COLUMN place_id BIGINT NULL DEFAULT NULL");
        }
        try (var statement = db.createStatement()) {
            for (String change : changes) {
                statement.execute(change);
            }
        }
    }

    private boolean missing(Connection db, String table, String column, boolean placeId) throws SQLException {
        var metadata = db.getMetaData();
        String pattern = metadata.storesUpperCaseIdentifiers() ? table.toUpperCase(Locale.ROOT) : table;
        boolean foundTable = false;
        try (var rows = metadata.getColumns(db.getCatalog(), db.getSchema(), pattern, null)) {
            while (rows.next()) {
                // Underscores in JDBC metadata patterns are wildcards.
                if (!pattern.equals(rows.getString("TABLE_NAME"))) continue;
                foundTable = true;
                if (!column.equalsIgnoreCase(rows.getString("COLUMN_NAME"))) continue;

                String type = rows.getString("TYPE_NAME").toUpperCase(Locale.ROOT);
                String value = rows.getString("COLUMN_DEF");
                boolean nullable = "YES".equals(rows.getString("IS_NULLABLE"));
                boolean generated = "YES".equals(rows.getString("IS_GENERATEDCOLUMN"));
                boolean identity = "YES".equals(rows.getString("IS_AUTOINCREMENT"));
                boolean compatible = placeId
                        ? type.equals("BIGINT") && nullable && value == null
                        : (type.equals("INT") || type.equals("INTEGER")) && "0".equals(value);
                if (!compatible || generated || identity) {
                    String expected = placeId ? "BIGINT NULL DEFAULT NULL" : "INT [NOT NULL] DEFAULT 0";
                    throw new SQLException("V25 " + table + "." + column + " expected " + expected
                            + ", actual " + type + (nullable ? " NULL" : " NOT NULL") + " DEFAULT " + value
                            + (generated ? " GENERATED" : "") + (identity ? " AUTO_INCREMENT" : ""));
                }
                return false;
            }
        }
        if (!foundTable) throw new SQLException("V25 missing table " + table);
        return true;
    }
}
