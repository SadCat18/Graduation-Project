package com.skatehub.security;

import com.fasterxml.jackson.databind.JsonNode;
import com.skatehub.SkateHubApplication;
import com.skatehub.board.entity.BoardPlanSnapshot;
import com.skatehub.board.repository.BoardPlanSnapshotRepository;
import com.skatehub.dao.AdminRepository;
import com.skatehub.dao.AiCoachSessionRepository;
import com.skatehub.dao.MessageRepository;
import com.skatehub.dao.SkateEquipmentRepository;
import com.skatehub.dao.UserRepository;
import com.skatehub.pojo.Admin;
import com.skatehub.pojo.AiCoachSession;
import com.skatehub.pojo.Message;
import com.skatehub.pojo.User;
import com.skatehub.pojo.auth.LoginRequest;
import com.skatehub.pojo.skate.SkateEquipment;
import com.skatehub.service.AuthService;
import com.skatehub.util.JwtTokenService;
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
import java.util.concurrent.Executors;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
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
    @Autowired MessageRepository messages;
    @Autowired SkateEquipmentRepository equipments;
    @Autowired AiCoachSessionRepository sessions;
    @Autowired BoardPlanSnapshotRepository plans;
    @Autowired JwtTokenService tokens;

    private JsonNode request(HttpMethod method, String path, String token, Object body, int status) {
        HttpHeaders headers = new HttpHeaders();
        if (token != null) headers.setBearerAuth(token);
        var response = http.exchange("/api/" + path, method, new HttpEntity<>(body, headers), JsonNode.class);
        assertThat(response.getStatusCode().value()).as("%s %s: %s", method, path, response.getBody())
                .isEqualTo(status >= 500 ? 200 : status);
        var result = response.getBody();
        assertThat(result).isNotNull();
        assertThat(result.path("code").asInt()).as("%s %s: %s", method, path, result).isEqualTo(status);
        if (status != 200) assertThat(result.hasNonNull("data")).isFalse();
        return result.path("data");
    }

    @Test
    void adminUsesTheFullMemberSurfaceWithoutInheritingAnyEqualIdUsersData() throws Exception {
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
        var legacyAdmin = new Admin();
        legacyAdmin.setAccount("legacy-admin");
        legacyAdmin.setPassword(passwords.encode(login.getPassword()));
        long legacyAdminId = admins.saveAndFlush(legacyAdmin).getAdminId();
        assertThat(users.existsById(legacyAdminId)).isFalse();
        var orphanedHistory = new AiCoachSession();
        orphanedHistory.setUserId(legacyAdminId);
        orphanedHistory.setSessionId("legacy-admin-private-session");
        orphanedHistory.setTitle("Old admin route once wrote a bare admin ID");
        sessions.saveAndFlush(orphanedHistory);

        String member = auth.userLogin(login).getToken();
        String manager = auth.adminLogin(login).getToken();
        var update = Map.of("bio", "updated");
        var change = Map.of("oldPassword", login.getPassword(), "newPassword", "ChangedOnly-456");
        request(GET, "user/profile", null, null, 401);
        request(GET, "skate/equipments", manager, null, 200);
        assertThat(users.findByManagedAdminId(id)).isEmpty();
        var executor = Executors.newFixedThreadPool(6);
        long adminMember;
        try {
            var results = executor.invokeAll(IntStream.range(0, 6).<java.util.concurrent.Callable<Long>>mapToObj(i ->
                    () -> request(GET, "user/profile", manager, null, 200).path("userId").asLong()).toList());
            var ids = new java.util.HashSet<Long>();
            for (var result : results) ids.add(result.get());
            assertThat(ids).hasSize(1).doesNotContain(id, legacyAdminId);
            adminMember = ids.iterator().next();
        } finally {
            executor.shutdownNow();
        }
        var memberData = request(GET, "user/profile", manager, null, 200);
        assertThat(memberData.path("username").asText()).startsWith("滑手-");
        assertThat(memberData.toString()).doesNotContain("password", "managedAdminId", login.getAccount());
        assertThat(users.findByManagedAdminId(id).orElseThrow().getUserId()).isEqualTo(adminMember);
        request(GET, "public/users/" + adminMember, null, null, 200);
        assertThat(request(PUT, "user/profile", manager, Map.of("bio", "管理员自己的滑板简介"), 200).path("bio").asText())
                .isEqualTo("管理员自己的滑板简介");
        request(PUT, "user/password", manager, change, 403);
        verifyMemberCapabilities(id, adminMember, member, manager);
        var unchanged = users.findById(id).orElseThrow();
        assertThat(unchanged.getBio()).isEqualTo("original");
        assertThat(unchanged.getPassword()).isEqualTo(user.getPassword());
        assertThat(unchanged.getTokenVersion()).isZero();
        // Member identities cannot log in directly even if their password column is populated.
        var managed = users.findById(adminMember).orElseThrow();
        managed.setPassword(passwords.encode(login.getPassword()));
        users.saveAndFlush(managed);
        var directLogin = new LoginRequest();
        directLogin.setAccount(managed.getUsername());
        directLogin.setPassword(login.getPassword());
        assertThatThrownBy(() -> auth.userLogin(directLogin)).hasMessage("账号或密码错误");
        request(GET, "user/profile", tokens.createToken(adminMember, "USER", managed.getUsername()), null, 401);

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
        assertThat(list.path("total").asInt()).isEqualTo(1);
        assertThat(list.at("/list/0/userId").asLong()).isEqualTo(id);
        assertThat(list.at("/list/0").has("password")).isFalse();
        long adminThread = request(POST, "messages/conversations", manager, Map.of("targetUserId", id), 200)
                .path("conversationId").asLong();
        assertThat(request(POST, "messages/conversations", member, Map.of("targetUserId", adminMember), 200)
                .path("conversationId").asLong()).isEqualTo(adminThread);
        request(POST, "messages/conversations", manager, Map.of("targetUserId", adminMember), 500);
        verifyAdminProfile(id, manager, member, previous);

        request(PUT, "admin/users/" + adminMember + "/status?status=1", manager, null, 200);
        request(GET, "user/profile", manager, null, 403);
        request(GET, "messages/unread-count", manager, null, 403);
        request(GET, "admin/profile", manager, null, 200);
        request(GET, "user/profile", member, null, 200);
        request(PUT, "admin/users/" + adminMember + "/status?status=0", manager, null, 200);
        assertThat(request(GET, "user/profile", manager, null, 200).path("userId").asLong()).isEqualTo(adminMember);

        var adminPassword = Map.of("oldPassword", "FixtureOnly-123", "newPassword", "AdminChanged!456");
        request(PUT, "admin/profile/password", member, adminPassword, 403);
        request(PUT, "admin/profile/password", manager, adminPassword, 200);
        request(GET, "admin/profile", manager, null, 401);
        request(GET, "user/profile", manager, null, 401);
        login.setPassword(adminPassword.get("newPassword"));
        var freshAdmin = auth.adminLogin(login).getToken();
        assertThat(request(GET, "user/profile", freshAdmin, null, 200).path("userId").asLong()).isEqualTo(adminMember);
        request(GET, "user/profile", member, null, 200);
    }

    private void verifyMemberCapabilities(long userId, long adminMember, String member, String manager) {
        var personalNotice = new Message();
        personalNotice.setUserId(userId);
        personalNotice.setContent("Private notice belongs only to the registered user");
        long noticeId = messages.saveAndFlush(personalNotice).getMsgId();
        assertThat(request(GET, "user/messages", manager, null, 200)).isEmpty();
        assertThat(request(GET, "user/notifications", manager, null, 200)).isEmpty();
        request(PUT, "user/messages/" + noticeId + "/read", manager, null, 500);
        request(PUT, "user/messages/read-all", manager, null, 200);
        assertThat(messages.findById(noticeId).orElseThrow().getIsRead()).isEqualTo("0");
        assertThat(request(GET, "user/messages", member, null, 200).get(0).path("msgId").asLong()).isEqualTo(noticeId);
        assertThat(request(GET, "user/dashboard", manager, null, 200).path("postCount").asInt()).isZero();
        assertThat(request(GET, "user/my-content", manager, null, 200).path("myPosts")).isEmpty();

        var post = Map.of("title", "滑板弯道练习", "content", "记录两次滑板弯道练习的观察和变化。", "category", "技巧交流");
        long memberPost = request(POST, "posts", member, post, 200).path("postId").asLong();
        var made = request(POST, "posts", manager, post, 200);
        long adminPost = made.path("postId").asLong();
        assertThat(made.path("userId").asLong()).isEqualTo(adminMember);
        assertThat(request(GET, "user/my-content", manager, null, 200).at("/myPosts/0/postId").asLong()).isEqualTo(adminPost);
        request(PUT, "posts/" + memberPost, manager, post, 500);
        request(DELETE, "posts/" + memberPost, manager, null, 500);
        assertThat(request(POST, "posts/" + memberPost + "/comments", manager, Map.of("content", "下次可以多练习低速重心切换。"), 200)
                .path("userId").asLong()).isEqualTo(adminMember);
        request(POST, "posts/" + memberPost + "/collect", manager, null, 200);
        assertThat(request(GET, "user/my-content", member, null, 200).path("myCollections")).isEmpty();
        request(POST, "users/" + userId + "/follow", manager, null, 200);
        assertThat(request(GET, "users/" + userId + "/followers", member, null, 200).get(0).path("userId").asLong())
                .isEqualTo(adminMember);

        var gear = new SkateEquipment();
        gear.setEquipmentName("隔离验收板面");
        long gearId = equipments.saveAndFlush(gear).getEquipmentId();
        request(POST, "skate/equipments/" + gearId + "/favorite", manager, null, 200);
        assertThat(request(GET, "user/equipment-favorites", manager, null, 200).size()).isOne();
        assertThat(request(GET, "user/equipment-favorites", member, null, 200)).isEmpty();
        request(GET, "user/gear-updates", manager, null, 200);
        request(GET, "user/trick-checkins", manager, null, 200);
        request(POST, "user/checkin", manager, null, 200);
        assertThat(request(GET, "user/checkin/status", member, null, 200).path("checkedInToday").asBoolean()).isFalse();
        request(POST, "user/places", manager, Map.of("name", "本地训练场地", "address", "实验地点"), 200);
        assertThat(request(POST, "activities", manager, Map.of("title", "讨论练习路线", "activityType", "滑板",
                "activityDesc", "一起了解这块本地训练场地的路线和练习内容。", "place", "中心广场", "maxNum", 4,
                "activityTime", java.time.LocalDateTime.now(java.time.ZoneId.of("Asia/Shanghai")).plusDays(1).withNano(0).toString()), 200)
                .path("userId").asLong()).isEqualTo(adminMember);
        assertThat(request(POST, "bulletins", manager, Map.of("title", "训练安排", "content", "讨论练习路线和时间安排",
                "bulletinType", "经验分享"), 200).path("publisherUserId").asLong()).isEqualTo(adminMember);

        var coaching = new AiCoachSession();
        coaching.setSessionId("ordinary-private-session");
        coaching.setUserId(userId);
        coaching.setTitle("Private AI training title");
        sessions.saveAndFlush(coaching);
        assertThat(request(GET, "ai/coach/sessions", manager, null, 200)).isEmpty();
        assertThat(request(GET, "ai/coach/sessions", member, null, 200).get(0).path("sessionId").asText())
                .isEqualTo(coaching.getSessionId());
        request(DELETE, "ai/coach/sessions/" + coaching.getSessionId(), manager, null, 500);
        assertThat(sessions.findById(coaching.getSessionId())).isPresent();
        var snapshot = new BoardPlanSnapshot();
        snapshot.setOwnerId(userId);
        snapshot.setKey("ordinary-private-plan");
        snapshot.setName("Private board plan title");
        snapshot.setContentJson("{}");
        plans.saveAndFlush(snapshot);
        request(GET, "user/board-plans/" + snapshot.getKey(), manager, null, 404);
        assertThat(request(GET, "user/board-plans", manager, null, 200).path("total").asInt()).isZero();
        request(GET, "admin/stats", manager, null, 200);
        request(GET, "admin/stats", member, null, 403);
        request(POST, "ai/chat", member, Map.of(), 403);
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

    @Test
    void adminMemberMigrationPreservesExistingAccountsAndCannotBindTwoProfiles() {
        var ds = new org.springframework.jdbc.datasource.DriverManagerDataSource(
                "jdbc:h2:mem:adminMemberUpgrade;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE", "sa", "");
        var db = new org.springframework.jdbc.core.JdbcTemplate(ds);
        db.execute("create table tb_admin (admin_id bigint primary key, account varchar(20))");
        db.execute("create table tb_user (user_id bigint primary key, username varchar(20))");
        db.update("insert into tb_admin values (1, 'same-account')");
        db.update("insert into tb_user values (1, 'same-account'),(2,'ordinary')");
        var flyway = org.flywaydb.core.Flyway.configure().dataSource(ds)
                .baselineOnMigrate(true).baselineVersion("23").target("24").load();
        assertThat(flyway.migrate().migrationsExecuted).isOne();
        assertThat(db.queryForObject("select token_version from tb_admin where admin_id=1", Integer.class)).isZero();
        assertThat(db.queryForObject("select username from tb_user where user_id=1 and managed_admin_id is null", String.class))
                .isEqualTo("same-account");
        assertThat(db.queryForObject("select count(*) from tb_user where managed_admin_id is null", Long.class)).isEqualTo(2L);
        db.update("insert into tb_user values (3,'managed',1)");
        assertThatThrownBy(() -> db.update("insert into tb_user values (4,'duplicate',1)"))
                .isInstanceOf(org.springframework.dao.DuplicateKeyException.class);
        assertThat(flyway.migrate().migrationsExecuted).isZero();
    }
}
