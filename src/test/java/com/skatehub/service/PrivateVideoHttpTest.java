package com.skatehub.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.skatehub.SkateHubApplication;
import com.skatehub.controller.PrivateVideoController;
import com.skatehub.dao.PrivateConversationRepository;
import com.skatehub.dao.PrivateMessageRepository;
import com.skatehub.dao.UserRepository;
import com.skatehub.pojo.PrivateConversation;
import com.skatehub.pojo.PrivateMessage;
import com.skatehub.pojo.User;
import com.skatehub.util.CurrentUser;
import com.skatehub.util.JwtTokenService;
import org.apache.catalina.connector.ClientAbortException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.web.context.request.async.AsyncRequestNotUsableException;
import org.springframework.web.method.annotation.ExceptionHandlerMethodResolver;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.time.Instant;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@SpringBootTest(classes = SkateHubApplication.class, webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"server.address=127.0.0.1","spring.config.location=optional:classpath:private-video-isolated.properties",
                "spring.datasource.url=jdbc:h2:mem:privatevideo;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE",
                "spring.datasource.driver-class-name=org.h2.Driver","spring.datasource.username=sa","spring.datasource.password=",
                "spring.jpa.hibernate.ddl-auto=create-drop","spring.flyway.enabled=false","spring.jpa.open-in-view=false",
                "jwt.secret=isolated-private-video-test-only-key-2026","jwt.expiration-hours=1",
                "spring.data.redis.repositories.enabled=false","news-sync.enabled=false","logging.level.root=WARN"})
class PrivateVideoHttpTest {
    @TempDir static Path files;
    @DynamicPropertySource
    static void storage(DynamicPropertyRegistry properties) {
        properties.add("PRIVATE_MESSAGE_DIR", files::toString);
    }

    @LocalServerPort int port;
    @Autowired JwtTokenService tokens;
    @Autowired PrivateVideoController controller;
    @Autowired PrivateConversationRepository chats;
    @Autowired PrivateMessageRepository messages;
    @Autowired UserRepository users;
    @Autowired JdbcTemplate jdbc;
    @Autowired PrivateVideoGrants grants;
    @Autowired ObjectMapper json;

    private static final String MARKER = "pm_video_context=" + "c".repeat(32);
    private final HttpClient http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).build();
    private User user;
    private PrivateMessage message;
    private PrivateConversation chat;
    private String path, bearer;
    private byte[] clip;

    @BeforeEach
    void setup() throws Exception {
        user = new User();
        user.setUsername("test-" + UUID.randomUUID().toString().substring(0, 8));
        user.setPassword("not-a-login");
        users.saveAndFlush(user);
        bearer = tokens.createToken(user.getUserId(), "USER", user.getUsername());
        chat = new PrivateConversation();
        chat.setUserAId(user.getUserId());
        chat.setUserBId(9999L);
        chats.saveAndFlush(chat);
        try (var input = getClass().getResourceAsStream("/private-video/clip.mp4")) {
            clip = input.readAllBytes();
        }
        message = new PrivateMessage();
        message.setConversationId(chat.getConversationId());
        message.setSenderId(user.getUserId());
        message.setReceiverId(chat.getUserBId());
        message.setContent("[视频]");
        message.setMessageType("video");
        message.setAttachmentName("test.mp4");
        message.setAttachmentType("video/mp4");
        message.setAttachmentKey(UUID.randomUUID().toString());
        message.setAttachmentSize((long) clip.length);
        Files.write(files.resolve(message.getAttachmentKey()), clip);
        messages.saveAndFlush(message);
        path = "/api/messages/conversations/" + chat.getConversationId() + "/messages/" + message.getMessageId() + "/video";
    }

    private HttpResponse<byte[]> call(String method, String url, String token, String cookies,
                                      String range, int status) throws Exception {
        var request = HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + url))
                .method(method, HttpRequest.BodyPublishers.noBody());
        if (token != null) request.header("Authorization", "Bearer " + token);
        if (cookies != null) request.header("Cookie", cookies);
        if (range != null) request.header("Range", range);
        if (method.equals("POST")) request.header("X-Forwarded-Proto", "https");
        var result = http.send(request.build(), HttpResponse.BodyHandlers.ofByteArray());
        assertThat(result.statusCode()).as(method + " " + url).isEqualTo(status);
        return result;
    }

    private String authorize(String cookies) throws Exception {
        var response = call("POST", path, bearer, cookies, null, 200);
        var data = json.readTree(response.body()).path("data");
        assertThat(data.path("url").asText()).isEqualTo(path);
        assertThat(data.path("downloadUrl").asText()).isEqualTo(path + "?download=true");
        assertThat(data.path("expiresInSeconds").asLong()).isBetween(1L, 300L);
        String cookie = response.headers().firstValue("Set-Cookie").orElseThrow();
        assertThat(cookie).contains("Path=" + path, "HttpOnly", "SameSite=Strict", "Secure").doesNotContain("Domain=");
        return MARKER + "; " + cookie.split(";")[0];
    }

    @Test
    void onlyCommittedVideoReadsHandleClientDisconnectsLocally() throws Exception {
        var resolver = new ExceptionHandlerMethodResolver(PrivateVideoController.class);
        var abort = new ClientAbortException(new IOException("Connection reset by peer"));
        var wrapped = new AsyncRequestNotUsableException("ServletOutputStream failed to write", abort);
        assertThat(resolver.resolveMethod(wrapped)).isEqualTo(resolver.resolveMethod(abort)).isNotNull();
        assertThat(resolver.resolveMethod(new IOException("disk read failed"))).isNull();
        assertThat(resolver.resolveMethod(new AsyncRequestNotUsableException("other", new IOException()))).isNull();

        var request = new MockHttpServletRequest("GET", path);
        var response = new MockHttpServletResponse();
        assertThatThrownBy(() -> controller.clientDisconnected(wrapped, request, response)).isSameAs(wrapped);
        response.setStatus(206);
        response.setContentType("video/mp4");
        response.flushBuffer();
        controller.clientDisconnected(wrapped, request, response);
        assertThat(response.getStatus()).isEqualTo(206);
        assertThat(response.getContentAsByteArray()).isEmpty();
        request.setMethod("POST");
        assertThatThrownBy(() -> controller.clientDisconnected(abort, request, response)).isSameAs(abort);
    }

    @Test
    void streamsRangesHeadAndAttachmentWithoutLoadingWholeVideoForInvalidRanges() throws Exception {
        String cookies = authorize(MARKER);
        var first = call("GET", path, null, cookies, "bytes=0-1", 206);
        assertThat(first.body()).containsExactly(clip[0], clip[1]);
        assertThat(first.headers().firstValue("Content-Range")).contains("bytes 0-1/" + clip.length);
        assertThat(first.headers().firstValue("Content-Type")).contains("video/mp4");
        assertThat(first.headers().firstValue("Cache-Control").orElseThrow()).contains("no-store");
        assertThat(first.headers().firstValue("Content-Disposition").orElseThrow()).startsWith("inline");
        assertThat(call("GET", path, null, cookies, "bytes=-2", 206).body())
                .containsExactly(clip[clip.length - 2], clip[clip.length - 1]);
        assertThat(call("GET", path, null, cookies, "bytes=" + (clip.length - 2) + "-", 206).body()).hasSize(2);
        var head = call("HEAD", path, null, cookies, null, 200);
        assertThat(head.headers().firstValueAsLong("Content-Length").orElseThrow()).isEqualTo(clip.length);
        assertThat(head.body()).isEmpty();
        assertThat(call("HEAD", path, null, cookies, "bytes=0-1", 206).body()).isEmpty();
        for (String range : new String[]{"bytes=" + clip.length + "-", "bytes=5-3", "bytes=-0"}) {
            var invalid = call("GET", path, null, cookies, range, 416);
            assertThat(invalid.body()).isEmpty();
            assertThat(invalid.headers().firstValue("Content-Range")).contains("bytes */" + clip.length);
        }
        var download = call("GET", path + "?download=true", null, cookies, null, 200);
        assertThat(download.body()).isEqualTo(clip);
        assertThat(download.headers().firstValue("Content-Disposition").orElseThrow()).startsWith("attachment");
    }

    @Test
    void lastByteOfTwoGiBUsesLongOffsets() throws Exception {
        message.setAttachmentKey(UUID.randomUUID().toString());
        message.setAttachmentSize(2_147_483_648L);
        try (var file = Files.newByteChannel(files.resolve(message.getAttachmentKey()),
                StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE, StandardOpenOption.SPARSE)) {
            file.position(2_147_483_647L);
            file.write(ByteBuffer.wrap(new byte[]{91}));
        }
        messages.saveAndFlush(message);
        String cookies = authorize(MARKER);
        var head = call("HEAD", path, null, cookies, null, 200);
        assertThat(head.headers().firstValue("Content-Length")).contains("2147483648");
        var tail = call("GET", path, null, cookies, "bytes=2147483647-", 206);
        assertThat(tail.headers().firstValue("Content-Range")).contains("bytes 2147483647-2147483647/2147483648");
        assertThat(tail.body()).containsExactly((byte) 91);
    }

    @Test
    void noGeneralAuthenticationAndNoReuseAfterSwitchRenewalExpiryOrClose() throws Exception {
        call("POST", path, null, MARKER, null, 401);
        call("POST", path, bearer, null, null, 400);
        String cookies = authorize(MARKER);
        call("GET", path, null, cookies.substring(MARKER.length() + 2), null, 401);
        call("GET", path, null, cookies.replace("cccc", "aaaa"), null, 401);
        call("GET", path.replace("/video", "/attachment"), null, cookies, null, 401);
        call("GET", path.replace("/messages/" + message.getMessageId(), "/messages/9999"), null, cookies, null, 401);
        call("GET", path.replace("/conversations/" + chat.getConversationId(), "/conversations/9999"), null, cookies, null, 401);
        call("GET", "/api/messages/unread-count", null, cookies, null, 401);
        call("GET", "/api/messages/unread-count", cookies.substring(cookies.lastIndexOf('=') + 1), null, null, 401);
        call("DELETE", path, null, cookies, null, 401);
        assertThat(call("GET", path.replace("/video", "/attachment"), bearer, null, null, 200).body()).isEqualTo(clip);
        String next = authorize(cookies);
        call("GET", path, null, cookies, null, 401);
        call("GET", path, null, next, null, 200);
        call("DELETE", path, bearer, next, null, 200);
        call("GET", path, null, next, null, 401);
        String expired = grants.issue(new PrivateVideoGrants.Grant(new CurrentUser(user.getUserId(), "USER", user.getUsername()),
                "c".repeat(32), path, message.getAttachmentKey(), Instant.EPOCH));
        call("GET", path, null, MARKER + "; pm_video=" + expired, null, 401);
    }

    @Test
    void sameNumericAdminIdIsNotTheUserAndOnlyGetsItsOwnVideo() throws Exception {
        long id = user.getUserId();
        jdbc.update("insert into tb_admin(admin_id,account,password,role,token_version) values (?,?,?,?,?)",
                id, "admin-" + id, "not-a-login", "1", 0);
        String asUser = authorize(MARKER);
        bearer = tokens.createToken(id, "ADMIN", "admin-" + id);
        call("POST", path, bearer, MARKER, null, 403);
        call("GET", path, bearer, asUser, null, 401);
        chat.setUserAId(-id);
        chats.saveAndFlush(chat);
        message.setSenderId(-id);
        messages.saveAndFlush(message);
        String asAdmin = authorize(MARKER);
        call("GET", path, null, asAdmin, "bytes=0-1", 206);
        call("GET", path, null, asUser, null, 404);
        jdbc.update("update tb_admin set token_version=1 where admin_id=?", id);
        call("GET", path, null, asAdmin, null, 401);
    }

    @Test
    void rechecksAccountConversationAndExactVideoOnEveryRead() throws Exception {
        String cookies = authorize(MARKER);
        user.setStatus("1");
        users.saveAndFlush(user);
        call("HEAD", path, null, cookies, null, 401);
        user.setStatus("0");
        users.saveAndFlush(user);
        chat.setUserAId(7777L);
        chats.saveAndFlush(chat);
        call("GET", path, null, cookies, null, 404);
        call("POST", path, bearer, MARKER, null, 404);
        chat.setUserAId(user.getUserId());
        chats.saveAndFlush(chat);
        message.setStatus("DELETED");
        messages.saveAndFlush(message);
        call("GET", path, null, cookies, null, 404);
        message.setStatus("NORMAL");
        message.setMessageType("image");
        messages.saveAndFlush(message);
        call("POST", path, bearer, MARKER, null, 404);
        call("GET", path, null, cookies, null, 404);
        message.setMessageType("video");
        message.setAttachmentKey(UUID.randomUUID().toString());
        Files.write(files.resolve(message.getAttachmentKey()), clip);
        messages.saveAndFlush(message);
        call("GET", path, null, cookies, null, 404);
        user.setTokenVersion(1);
        users.saveAndFlush(user);
        call("GET", path, null, cookies, null, 401);
    }
}
