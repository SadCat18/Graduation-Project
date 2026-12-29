package com.skatehub.migration;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class UserActivityColumnsMigrationTest {
    private final DriverManagerDataSource ds = new DriverManagerDataSource(
            "jdbc:h2:mem:" + UUID.randomUUID() + ";MODE=MySQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1", "sa", "");
    private final JdbcTemplate db = new JdbcTemplate(ds);
    private final Flyway flyway = Flyway.configure().dataSource(ds)
            .baselineOnMigrate(true).baselineVersion("24").target("25").load();

    @Test
    void suppliesDefaultsForOldAndNewRowsAndRunsOnce() {
        db.execute("create table tb_user(user_id bigint primary key)");
        db.execute("create table tb_activity(activity_id bigint primary key)");
        db.update("insert into tb_user values(1)");
        db.update("insert into tb_activity values(1)");
        assertThat(flyway.migrate().migrationsExecuted).isOne();
        db.update("insert into tb_user(user_id) values(2)");
        db.update("insert into tb_activity(activity_id) values(2)");
        assertThat(db.queryForObject("select count(*) from tb_user where exp=0 and token_version=0", Integer.class)).isEqualTo(2);
        assertThat(db.queryForObject("select count(*) from tb_activity where place_id is null", Integer.class)).isEqualTo(2);
        assertThat(flyway.migrate().migrationsExecuted).isZero();
    }

    @ParameterizedTest
    @ValueSource(strings = {"exp", "token_version"})
    void addsOnlyTheMissingColumn(String existing) {
        String missing = existing.equals("exp") ? "token_version" : "exp";
        db.execute("create table tb_user(user_id bigint primary key, " + existing + " int default 0)");
        db.execute("create table tb_activity(place_id bigint null)");
        db.update("insert into tb_user values(1,137),(2,null)");
        db.update("insert into tb_activity values(901)");
        flyway.migrate();
        assertThat(db.queryForList("select " + existing + " from tb_user order by user_id", Integer.class))
                .containsExactly(137, null);
        assertThat(db.queryForList("select " + missing + " from tb_user", Integer.class)).containsExactly(0, 0);
        assertThat(db.queryForObject("select place_id from tb_activity", Long.class)).isEqualTo(901L);
    }

    @ParameterizedTest
    @ValueSource(strings = {"varchar(20)", "bigint not null", "bigint default 1"})
    void lateConflictLeavesUserTableUntouched(String definition) {
        db.execute("create table tb_user(user_id bigint primary key)");
        db.execute("create table tb_activity(place_id " + definition + ")");
        db.update("insert into tb_activity values(42)");
        assertThatThrownBy(flyway::migrate).hasStackTraceContaining("tb_activity.place_id expected BIGINT NULL DEFAULT NULL, actual");
        assertThat(db.queryForObject("select count(*) from information_schema.columns where table_name='tb_user'", Integer.class))
                .isOne();
        assertThat(db.queryForObject("select place_id from tb_activity", String.class)).isEqualTo("42");
    }
}
