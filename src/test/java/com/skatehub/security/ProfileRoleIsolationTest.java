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
        request(GET, "user/profile", auth.userLogin(login).getToken(), null, 200);

        var list = request(GET, "admin/users", manager, null, 200);
        assertThat(list.at("/list/0/userId").asLong()).isEqualTo(id);
        assertThat(list.at("/list/0").has("password")).isFalse();
        request(POST, "messages/conversations", manager, Map.of("targetUserId", id), 200);
    }
}
