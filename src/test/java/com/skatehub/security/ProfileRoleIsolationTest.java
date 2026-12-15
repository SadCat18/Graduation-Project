package com.skatehub.security;

import com.fasterxml.jackson.databind.JsonNode;
import com.skatehub.SkateHubApplication;
import com.skatehub.dao.AdminRepository;
import com.skatehub.dao.UserRepository;
import com.skatehub.pojo.Admin;
import com.skatehub.pojo.User;
import com.skatehub.pojo.auth.LoginRequest;
import com.skatehub.service.AuthService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.http.HttpMethod.*;

@SpringBootTest(classes = SkateHubApplication.class, webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
                "server.address=127.0.0.1",
                "spring.config.location=optional:classpath:profile-isolation-test.properties",
                "spring.autoconfigure.exclude=org.springframework.boot.autoconfigure.security.servlet.UserDetailsServiceAutoConfiguration",
                "spring.datasource.url=jdbc:h2:mem:profile-isolation;MODE=MySQL;DATABASE_TO_LOWER=TRUE",
                "spring.datasource.driver-class-name=org.h2.Driver", "spring.datasource.username=sa",
                "spring.jpa.hibernate.ddl-auto=create-drop", "spring.flyway.enabled=false",
                "spring.data.redis.repositories.enabled=false", "news-sync.enabled=false",
                "jwt.secret=${random.uuid}", "jwt.expiration-hours=1", "logging.level.root=WARN"
        })
class ProfileRoleIsolationTest {
    @Autowired TestRestTemplate http;
    @Autowired AuthService auth;
    @Autowired UserRepository users;
    @Autowired AdminRepository admins;
    @Autowired PasswordEncoder passwords;

    private JsonNode request(HttpMethod method, String path, String token, Object body, int status) {
        HttpHeaders headers = new HttpHeaders();
        if (token != null) headers.setBearerAuth(token);
        var response = http.exchange("/api/" + path, method, new HttpEntity<>(body, headers), JsonNode.class);
        assertThat(response.getStatusCode().value()).as("%s %s", method, path).isEqualTo(status);
        var result = response.getBody();
        assertThat(result).isNotNull();
        assertThat(result.path("code").asInt()).isEqualTo(status);
        if (status != 200) assertThat(result.hasNonNull("data")).isFalse();
        return result.path("data");
    }

    @Test
    void sameIdAndNameDoNotGrantAccessToPersonalDataOrPassword() {
        var login = new LoginRequest();
        login.setAccount("same-name");
        login.setPassword("FixtureOnly-123");
        var user = new User();
        user.setUsername(login.getAccount());
        user.setPassword(passwords.encode(login.getPassword()));
        user.setBio("original");
        long id = users.save(user).getUserId();
        var admin = new Admin();
        admin.setAccount(login.getAccount());
        admin.setPassword(passwords.encode(login.getPassword()));
        assertThat(admins.save(admin).getAdminId()).isEqualTo(id);

        String member = auth.userLogin(login).getToken();
        String manager = auth.adminLogin(login).getToken();
        var update = Map.of("bio", "updated");
        var change = Map.of("oldPassword", login.getPassword(), "newPassword", "ChangedOnly-456");
        request(GET, "user/profile", null, null, 401);
        for (String path : List.of("profile", "dashboard", "my-content", "messages", "notifications")) {
            request(GET, "user/" + path, manager, null, 403);
        }
        request(PUT, "user/profile", manager, update, 403);
        request(PUT, "user/password", manager, change, 403);
        request(PUT, "user/messages/1/read", manager, null, 403);
        request(PUT, "user/messages/read-all", manager, null, 403);
        var unchanged = users.findById(id).orElseThrow();
        assertThat(unchanged.getBio()).isEqualTo("original");
        assertThat(unchanged.getPassword()).isEqualTo(user.getPassword());
        assertThat(unchanged.getTokenVersion()).isZero();

        var profile = request(GET, "user/profile", member, null, 200);
        assertThat(profile.path("userId").asLong()).isEqualTo(id);
        assertThat(profile.has("password")).isFalse();
        assertThat(request(PUT, "user/profile", member, update, 200).has("password")).isFalse();
        assertThat(request(GET, "user/profile", member, null, 200).path("bio").asText()).isEqualTo("updated");
        for (String gender : List.of("0", "1", "2", "男", "女")) {
            String avatar = "/upload/images/20261215/avatar-" + gender + ".png";
            var saved = request(PUT, "user/profile", member, Map.of("avatar", avatar, "gender", gender), 200);
            assertThat(saved.path("avatar").asText()).isEqualTo(avatar);
            var fresh = request(GET, "user/profile", member, null, 200);
            assertThat(fresh.path("gender").asText()).isEqualTo(gender);
            assertThat(fresh.path("avatar").asText()).isEqualTo(avatar);
        }
        var previous = users.findById(id).orElseThrow().getAvatar();
        for (String invalid : List.of("3", "男女", "other")) {
            request(PUT, "user/profile", member, Map.of("avatar", "/invalid.png", "gender", invalid), 400);
            assertThat(users.findById(id).orElseThrow().getAvatar()).isEqualTo(previous);
        }
        request(PUT, "user/password", member, change, 200);
        request(GET, "user/profile", member, null, 401);
        login.setPassword(change.get("newPassword"));
        member = auth.userLogin(login).getToken();
        request(GET, "user/profile", member, null, 200);

        var list = request(GET, "admin/users", manager, null, 200);
        assertThat(list.at("/list/0/userId").asLong()).isEqualTo(id);
        assertThat(list.at("/list/0").has("password")).isFalse();
        request(POST, "messages/conversations", manager, Map.of("targetUserId", id), 200);
        verifyAdminProfile(id, manager, member, previous);
    }

    private void verifyAdminProfile(long id, String manager, String member, String userAvatar) {
        String avatar = "/upload/images/20261215/0123456789abcdef0123456789abcdef.png";
        String path = "admin/profile";
        request(GET, path, null, null, 401);
        request(GET, path, member, null, 403);
        request(PUT, path, member, Map.of("avatar", avatar), 403);
        var before = admins.findById(id).orElseThrow();
        var saved = request(PUT, path, manager, Map.of("adminId", id + 1, "account", "changed",
                "password", "changed", "role", "0", "realName", "测试姓名", "phone", "13800000000", "avatar", avatar), 200);
        assertThat(saved.path("adminId").asLong()).isEqualTo(id);
        assertThat(saved.path("account").asText()).isEqualTo(before.getAccount());
        assertThat(saved.path("realName").asText()).isEqualTo("测试姓名");
        assertThat(saved.path("phone").asText()).isEqualTo("13800000000");
        assertThat(saved.path("avatar").asText()).isEqualTo(avatar);
        assertThat(saved.has("password") || saved.has("role")).isFalse();
        var after = admins.findById(id).orElseThrow();
        assertThat(after.getPassword()).isEqualTo(before.getPassword());
        assertThat(after.getRole()).isEqualTo(before.getRole());
        for (String invalid : List.of("https://example.org/a.jpg", "data:image/png;base64,abc",
                "//example.org/a.jpg", "/upload/images/../a.jpg", avatar+"?x=1", avatar+".svg")) {
            request(PUT, path, manager, Map.of("avatar", invalid), 400);
        }
        request(PUT, path, manager, Map.of("phone", "123"), 400);
        request(PUT, path, manager, Map.of("realName", "12345678901"), 400);
        assertThat(request(GET, path, manager, null, 200)).isEqualTo(saved);
        assertThat(request(GET, "user/profile", member, null, 200).path("avatar").asText()).isEqualTo(userAvatar);
        var peer = request(GET, "messages/conversations", member, null, 200).at("/list/0");
        assertThat(peer.path("otherRole").asText()).isEqualTo("ADMIN");
        assertThat(peer.path("otherUsername").asText()).isEqualTo("管理员");
        assertThat(peer.path("otherAvatar").asText()).isEqualTo(avatar);
        assertThat(peer.toString()).doesNotContain(before.getAccount(), "测试姓名", "13800000000", "password");
        assertThat(request(GET, "messages/conversations", manager, null, 200)
                .at("/list/0/otherAvatar").asText()).isEqualTo(userAvatar);
        request(PUT, path, manager, Map.of("avatar", "", "phone", "", "realName", ""), 200);
        assertThat(request(GET, "messages/conversations", member, null, 200)
                .at("/list/0").hasNonNull("otherAvatar")).isFalse();
    }

    @Test
    void adminAvatarMigrationKeepsExistingAccounts() {
        var ds = new org.springframework.jdbc.datasource.DriverManagerDataSource(
                "jdbc:h2:mem:adminAvatarUpgrade;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE", "sa", "");
        var db = new org.springframework.jdbc.core.JdbcTemplate(ds);
        db.execute("create table tb_admin (admin_id bigint primary key, account varchar(20))");
        db.update("insert into tb_admin values (1, 'existing')");
        var flyway = org.flywaydb.core.Flyway.configure().dataSource(ds)
                .baselineOnMigrate(true).baselineVersion("19").target("20").load();
        assertThat(flyway.migrate().migrationsExecuted).isOne();
        assertThat(db.queryForObject("select account from tb_admin where avatar is null", String.class)).isEqualTo("existing");
        assertThat(flyway.migrate().migrationsExecuted).isZero();
    }
}
