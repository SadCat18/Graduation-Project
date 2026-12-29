package com.skatehub.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.skatehub.dao.PrivateConversationRepository;
import com.skatehub.dao.PrivateMessageRepository;
import com.skatehub.dao.UserRepository;
import com.skatehub.pojo.PrivateConversation;
import com.skatehub.pojo.message.PrivateMessageTime;
import com.skatehub.util.CurrentUser;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.Mockito;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.transaction.support.TransactionTemplate;

import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import javax.sound.sampled.AudioFileFormat;
import javax.sound.sampled.AudioFormat;
import javax.sound.sampled.AudioInputStream;
import javax.sound.sampled.AudioSystem;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(classes = com.skatehub.SkateHubApplication.class, properties = {
        "spring.autoconfigure.exclude=org.springframework.boot.autoconfigure.security.servlet.UserDetailsServiceAutoConfiguration",
        "spring.config.location=optional:classpath:private-message-isolated.properties",
        "spring.datasource.url=jdbc:h2:mem:pm;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE",
        "spring.datasource.driver-class-name=org.h2.Driver","spring.datasource.username=sa","spring.datasource.password=",
        "spring.jpa.hibernate.ddl-auto=create-drop","spring.flyway.enabled=false","spring.jpa.open-in-view=false",
        "jwt.secret=isolated-private-message-service-tests-2026","jwt.expiration-hours=1",
        "spring.data.redis.repositories.enabled=false","news-sync.enabled=false","logging.level.root=WARN"})
@AutoConfigureMockMvc
class PrivateMessageMediaTest {
    @TempDir static Path files;

    @DynamicPropertySource
    static void storage(DynamicPropertyRegistry properties) {
        properties.add("PRIVATE_MESSAGE_DIR", () -> files.resolve("store").toString());
    }

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired JdbcTemplate jdbc;
    @Autowired TransactionTemplate tx;
    @Autowired PrivateConversationRepository chats;
    @Autowired PrivateMessageRepository messages;
    @Autowired UserRepository users;
    @Autowired PrivateMessageService service;

    private String base;
    private Long id;

    @BeforeEach
    void open() {
        var chat = new PrivateConversation();
        chat.setUserAId(111L);
        chat.setUserBId(222L);
        id = chats.findByUserAIdAndUserBId(111L, 222L).orElseGet(() -> chats.save(chat)).getConversationId();
        base = "/api/messages/conversations/" + id;
        // Media tests exercise two-way attachments between existing friends (stranger default LIMITED is tested separately).
        jdbc.update("merge into tb_private_user_setting (owner_key, allow_stranger_mode, nudge_suffix, desktop_notify, in_app_banner, sound_enabled, chat_theme) key(owner_key) values (111, 'ALL', '的滑板', 0, 1, 0, 'clean')");
        jdbc.update("merge into tb_private_user_setting (owner_key, allow_stranger_mode, nudge_suffix, desktop_notify, in_app_banner, sound_enabled, chat_theme) key(owner_key) values (222, 'ALL', '的滑板', 0, 1, 0, 'clean')");
        jdbc.update("merge into tb_private_user_setting (owner_key, allow_stranger_mode, nudge_suffix, desktop_notify, in_app_banner, sound_enabled, chat_theme) key(owner_key) values (333, 'ALL', '的滑板', 0, 1, 0, 'clean')");
    }

    private RequestPostProcessor actor(long user, String role) {
        return authentication(new UsernamePasswordAuthenticationToken(new CurrentUser(user, role, "test"), null,
                List.of(new SimpleGrantedAuthority("ROLE_" + role))));
    }

    private JsonNode data(ResultActions result) throws Exception {
        var response = result.andExpect(status().isOk()).andExpect(jsonPath("$.code").value(200)).andReturn().getResponse();
        return json.readTree(response.getContentAsByteArray()).get("data");
    }

    @Test
    void emojiRoundTripPreservesTextAndBothPreviewBoundaries() throws Exception {
        var sender = actor(111,"USER");
        var reader = actor(222,"USER");
        for (String text : List.of("🛌🛌🛌", "🛏️", "中文🛌混合🛏️", "中".repeat(79)+"🛌尾",
                "中".repeat(198)+"🛌", "中".repeat(200)+"🛌尾", "🛌".repeat(100))) {
            var sent = data(mvc.perform(post(base+"/send").with(sender).contentType("application/json")
                    .content(json.writeValueAsBytes(java.util.Map.of("content", text))))).get("message");
            assertThat(sent.path("content").asText()).isEqualTo(text);
            long mid = sent.path("messageId").asLong();
            assertThat(messages.findById(mid).orElseThrow().getContent()).isEqualTo(text);
            int[] points = text.codePoints().limit(200).toArray();
            String summary = new String(points, 0, points.length);
            assertThat(chats.findById(id).orElseThrow().getLastMessageContent()).isEqualTo(summary);
            assertThat(data(mvc.perform(get("/api/messages/conversations").with(reader)))
                    .at("/list/0/lastMessageContent").asText()).isEqualTo(summary);
            assertThat(data(mvc.perform(get(base+"/messages").param("size","1").with(reader)))
                    .at("/list/0/content").asText()).isEqualTo(text);
            String expected = text.codePointCount(0,text.length()) <= 80 ? text
                    : new String(text.codePoints().limit(80).toArray(), 0, 80)+"…";
            var reply = data(mvc.perform(post(base+"/send").with(reader).contentType("application/json")
                    .content(json.writeValueAsBytes(java.util.Map.of("content", "收到", "replyToMessageId", mid)))));
            assertThat(reply.at("/message/replyTo/preview").asText()).isEqualTo(expected);
            var page = data(mvc.perform(get(base+"/messages").param("size","2").with(sender)));
            assertThat(page.at("/list/0/content").asText()).isEqualTo(text);
            assertThat(page.at("/list/1/replyTo/preview").asText()).isEqualTo(expected);
        }
    }

    @Test
    void emojiMigrationPreservesExistingValuesAndNullability() {
        var ds = new org.springframework.jdbc.datasource.DriverManagerDataSource(
                "jdbc:h2:mem:emojiUpgrade;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE", "sa", "");
        var db = new JdbcTemplate(ds);
        db.execute("create table tb_private_message (content varchar(1000) not null)");
        db.execute("create table tb_private_conversation (last_message_content varchar(200))");
        db.update("insert into tb_private_message values ('原文')");
        db.update("insert into tb_private_conversation values (null)");
        var flyway = org.flywaydb.core.Flyway.configure().dataSource(ds)
                .baselineOnMigrate(true).baselineVersion("20").target("21").load();
        assertThat(flyway.migrate().migrationsExecuted).isOne();
        assertThat(db.queryForObject("select content from tb_private_message", String.class)).isEqualTo("原文");
        assertThat(db.queryForObject("select last_message_content from tb_private_conversation", String.class)).isNull();
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> db.update("insert into tb_private_message values (null)"))
                .isInstanceOf(org.springframework.dao.DataIntegrityViolationException.class);
        db.update("insert into tb_private_message values (?)", "🛌🛌🛌");
        db.update("update tb_private_conversation set last_message_content=?", "🛏️");
        assertThat(db.queryForObject("select last_message_content from tb_private_conversation", String.class)).isEqualTo("🛏️");
        assertThat(flyway.migrate().migrationsExecuted).isZero();
    }

    @Test
    void textTimeAndReceiptsSurviveReload() throws Exception {
        for (String wall : List.of("2026-12-31T23:59:59", "2027-01-01T00:00:00")) {
            JsonNode sent;
            try (var clock = Mockito.mockStatic(PrivateMessageTime.class, Mockito.CALLS_REAL_METHODS)) {
                clock.when(PrivateMessageTime::now).thenReturn(LocalDateTime.parse(wall));
                sent = data(mvc.perform(post(base + "/send").with(actor(111,"USER"))
                        .contentType("application/json").content("{\"content\":\"test\"}"))).get("message");
            }
            long mid = sent.get("messageId").asLong();
            assertThat(sent.path("readStatus").textValue()).isEqualTo("0");
            assertThat(sent.path("createTime").textValue()).isEqualTo(wall + "+08:00");
            String raw = jdbc.queryForObject("select cast(create_time as char(19)) from tb_private_message where message_id=?",
                    String.class, mid);
            String reread = data(mvc.perform(get(base + "/messages").param("size","1").with(actor(222,"USER"))))
                    .at("/list/0/createTime").asText();
            String summary = data(mvc.perform(get("/api/messages/conversations").with(actor(111,"USER"))))
                    .at("/list/0/lastMessageTime").asText();
            System.out.printf("JVM=%s send=%s database=%s GET=%s summary=%s%n",
                    java.time.ZoneId.systemDefault(), sent.get("createTime"), raw, reread, summary);
            assertThat(raw).isEqualTo(wall.replace('T',' '));
            assertThat(reread).isEqualTo(wall + "+08:00");
            assertThat(summary).isEqualTo(reread);
            String cursor = "{\"lastReadMessageId\":" + mid + "}";
            for (long user : List.of(111L,222L)) {
                data(mvc.perform(post(base + "/read").with(actor(user,"USER")).contentType("application/json").content(cursor)));
                assertThat(messages.findById(mid).orElseThrow().getReadStatus()).isEqualTo(user == 111 ? "0" : "1");
            }
        }
    }

    // FFmpeg synthetic blue frames, 64x48 at 5 fps for one second. No captured media.
    private byte[] clip(String name) throws Exception {
        try (var in = getClass().getResourceAsStream("/private-video/" + name)) {
            return in.readAllBytes();
        }
    }

    @Test
    void videoRoundTripsWithRepliesAndPrivatePlayback() throws Exception {
        var sender = actor(111,"USER");
        var receiver = actor(222,"USER");
        var text = data(mvc.perform(post(base+"/send").with(receiver).contentType("application/json")
                .content("{\"content\":\"show me\"}"))).at("/message/messageId");
        for (String name : List.of("clip.mp4","clip.frag.mp4","clip.mov","clip.m4v","clip.webm","clip.live.webm")) {
            String type = name.endsWith(".mov") ? "video/quicktime" : name.endsWith(".webm") ? "video/webm" : "video/mp4";
            String declared = name.endsWith(".m4v") ? "video/x-m4v" : name.endsWith(".webm") ? type+";codecs=vp9" : type;
            var file = new MockMultipartFile("file", name, declared, clip(name));
            var message = data(mvc.perform(multipart(base+"/send").file(file).with(sender)
                    .param("replyToMessageId",text.asText()))).get("message");
            assertThat(message.path("messageType").asText()).isEqualTo("video");
            assertThat(message.path("content").asText()).isEqualTo("[视频]");
            assertThat(message.at("/replyTo/preview").asText()).isEqualTo("show me");
            assertThat(message.at("/attachment/contentType").asText()).isEqualTo(type);
            assertThat(message.toString()).doesNotContain("durationMs","attachmentKey");
            assertThat(chats.findById(id).orElseThrow().getLastMessageContent()).isEqualTo("[视频]");
            var latest = data(mvc.perform(get(base+"/messages").param("size","1").with(receiver))).at("/list/0");
            assertThat(latest.get("attachment")).isEqualTo(message.get("attachment"));
            String path = base+"/messages/"+message.get("messageId");
            mvc.perform(get(path+"/attachment").with(receiver)).andExpect(status().isOk())
                    .andExpect(header().string("Cache-Control",containsString("no-store")))
                    .andExpect(header().string("Content-Disposition",containsString("inline")))
                    .andExpect(header().string("X-Content-Type-Options","nosniff"))
                    .andExpect(content().contentType(type)).andExpect(content().bytes(file.getBytes()));
            mvc.perform(get(path+"/attachment")).andExpect(status().isUnauthorized());
            mvc.perform(get(path+"/attachment").with(actor(333,"USER"))).andExpect(status().isNotFound());
            mvc.perform(get(path+"/attachment").with(actor(111,"ADMIN"))).andExpect(status().isForbidden());
            mvc.perform(post(path+"/sticker").with(receiver)).andExpect(jsonPath("$.code").value(500));
            mvc.perform(multipart("/api/messages/stickers").file(file).with(sender)).andExpect(jsonPath("$.code").value(500));
            var quoted = data(mvc.perform(post(base+"/send").with(receiver).contentType("application/json")
                    .content("{\"content\":\"ok\",\"replyToMessageId\":"+message.get("messageId")+"}")))
                    .at("/message/replyTo");
            assertThat(quoted.path("preview").asText()).isEqualTo("[视频]");
            assertThat(quoted.path("messageType").asText()).isEqualTo("video");
        }
    }

    @Test
    void invalidVideosAreRejectedAndRolledBack() throws Exception {
        Files.createDirectories(files.resolve("store"));
        long rows = messages.count(), stored = fileCount();
        byte[] mp4 = clip("clip.mp4"), webm = clip("clip.webm");
        var latin = java.nio.charset.StandardCharsets.ISO_8859_1;
        byte[] audio = new String(mp4, latin).replace("vide","soun").getBytes(latin);
        byte[] noCodec = new String(webm, latin).replace("V_VP9","A_OPS").getBytes(latin);
        byte[] invalidSize = mp4.clone();
        invalidSize[0] = 127;
        for (var file : List.of(
                new MockMultipartFile("file","a.mp4","video/mp4",audio),
                new MockMultipartFile("file","a.mp4","video/mp4",invalidSize),
                new MockMultipartFile("file","a.mp4","video/mp4",java.util.Arrays.copyOf(mp4,32)),
                new MockMultipartFile("file","a.webm","video/webm",noCodec),
                new MockMultipartFile("file","a.webm","video/webm",java.util.Arrays.copyOf(webm,webm.length-1)),
                new MockMultipartFile("file","a.webm","video/webm",mp4),
                new MockMultipartFile("file","a.mov","video/quicktime",mp4),
                new MockMultipartFile("file","a.mp4","video/webm",mp4),
                new MockMultipartFile("file","a.mp4","application/octet-stream",mp4),
                new MockMultipartFile("file","a.mp4",null,mp4),
                new MockMultipartFile("file","a.mp4","video/mp4",mp4) {
                    @Override public long getSize() { return 2_147_483_649L; }
                })) {
            mvc.perform(multipart(base+"/send").file(file).with(actor(111,"USER")))
                    .andExpect(jsonPath("$.code").value(500));
        }
        assertThat(messages.count()).isEqualTo(rows);
        assertThat(fileCount()).isEqualTo(stored);
    }

    @Test
    void receivedVoiceListeningIsPrivateIdempotentAndIndependentOfRead() throws Exception {
        var sender = actor(111,"USER");
        var receiver = actor(222,"USER");
        var voice = new MockMultipartFile("file","hold.wav","audio/wav",wav(16000));
        var first = data(mvc.perform(multipart(base+"/send").file(voice).with(sender))).get("message");
        assertThat(first.has("voiceListened")).isFalse();
        long firstId = first.get("messageId").asLong();
        String path = base+"/messages/"+firstId;
        data(mvc.perform(post(base+"/read").with(receiver)));
        mvc.perform(get(path+"/attachment").with(receiver)).andExpect(status().isOk());
        var read = data(mvc.perform(get(base+"/messages").with(receiver).param("size","1"))).at("/list/0");
        assertThat(read.path("readStatus").asText()).isEqualTo("1");
        assertThat(read.path("voiceListened").booleanValue()).isFalse();
        assertThat(read.path("voiceListened").isBoolean()).isTrue();
        mvc.perform(post(path+"/listened")).andExpect(status().isUnauthorized());
        mvc.perform(post(path+"/listened").with(sender)).andExpect(jsonPath("$.code").value(500));
        mvc.perform(post(path+"/listened").with(actor(222,"ADMIN"))).andExpect(status().isForbidden());
        assertThat(messages.findById(firstId).orElseThrow().isVoiceListened()).isFalse();
        long secondId = data(mvc.perform(multipart(base+"/send").file(voice).with(sender))).at("/message/messageId").asLong();
        String second = base+"/messages/"+secondId+"/listened";
        data(mvc.perform(post(second).with(receiver)));
        data(mvc.perform(post(second).with(receiver)));
        var page = data(mvc.perform(get(base+"/messages").with(receiver).param("size","2")));
        assertThat(page.at("/list/1/voiceListened").asBoolean()).isTrue();
        assertThat(page.at("/list/1/readStatus").asText()).isEqualTo("0");
        assertThat(page.at("/list/0/voiceListened").asBoolean()).isFalse();
        data(mvc.perform(post(path+"/listened").with(receiver)));
        var history = data(mvc.perform(get(base).with(receiver).param("beforeMessageId", Long.toString(secondId))
                .param("size","1")));
        assertThat(history.at("/list/0/voiceListened").asBoolean()).isTrue();
        assertThat(data(mvc.perform(get(base+"/messages").with(sender).param("size","1")))
                .at("/list/0").has("voiceListened")).isFalse();
        var text = data(mvc.perform(post(base+"/send").with(sender).contentType("application/json")
                .content("{\"content\":\"hello\"}"))).at("/message/messageId");
        mvc.perform(post(base+"/messages/"+text+"/listened").with(receiver)).andExpect(jsonPath("$.code").value(500));
        jdbc.update("update tb_private_message set status='DELETED' where message_id=?",secondId);
        mvc.perform(post(second).with(receiver)).andExpect(jsonPath("$.code").value(500));
    }

    private MockMultipartFile poster(int width) throws Exception {
        var out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(width, 16, BufferedImage.TYPE_INT_RGB), "jpeg", out);
        out.writeBytes("discard-trailing-payload".getBytes());
        return new MockMultipartFile("thumbnail","cover.jpg","image/jpeg",out.toByteArray());
    }

    @Test
    void imageThumbnailIsPrivateAndOriginalRemainsAvailable() throws Exception {
        var out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(80, 40, BufferedImage.TYPE_INT_RGB), "png", out);
        var original = new MockMultipartFile("file", "picture.png", "image/png", out.toByteArray());
        var sender = actor(111, "USER");
        var receiver = actor(222, "USER");
        var old = data(mvc.perform(multipart(base + "/send").file(original).with(sender))).get("message");
        assertThat(old.path("hasThumbnail").isBoolean()).isTrue();
        assertThat(old.path("hasThumbnail").asBoolean()).isFalse();
        String oldPath = base + "/messages/" + old.get("messageId");
        mvc.perform(get(oldPath + "/thumbnail").with(receiver)).andExpect(status().isNotFound());
        mvc.perform(get(oldPath + "/attachment").with(receiver)).andExpect(content().bytes(original.getBytes()));

        var sent = data(mvc.perform(multipart(base + "/send").file(original).file(poster(64))
                .param("replyToMessageId", old.get("messageId").asText()).with(sender))).get("message");
        assertThat(sent.path("messageType").asText()).isEqualTo("image");
        assertThat(sent.path("hasThumbnail").asBoolean()).isTrue();
        assertThat(sent.at("/replyTo/preview").asText()).isEqualTo("[图片]");
        assertThat(sent.toString()).doesNotContain("thumbnailKey", "thumbnailSize");
        assertThat(data(mvc.perform(get(base + "/messages").param("size", "1").with(receiver)))
                .at("/list/0/hasThumbnail").asBoolean()).isTrue();
        String path = base + "/messages/" + sent.get("messageId");
        for (var member : List.of(sender, receiver)) {
            byte[] preview = mvc.perform(get(path + "/thumbnail").with(member)).andExpect(status().isOk())
                    .andExpect(content().contentType("image/jpeg"))
                    .andExpect(header().string("Cache-Control", containsString("no-store")))
                    .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                    .andReturn().getResponse().getContentAsByteArray();
            assertThat(ImageIO.read(new ByteArrayInputStream(preview)).getWidth()).isEqualTo(64);
            assertThat(new String(preview, java.nio.charset.StandardCharsets.ISO_8859_1))
                    .doesNotContain("discard-trailing-payload");
            mvc.perform(get(path + "/attachment").with(member)).andExpect(content().bytes(original.getBytes()));
        }
        mvc.perform(get(path + "/thumbnail")).andExpect(status().isUnauthorized());
        mvc.perform(get(path + "/thumbnail").with(actor(333, "USER"))).andExpect(status().isNotFound());
        mvc.perform(get(path + "/thumbnail").with(actor(222, "ADMIN"))).andExpect(status().isForbidden());
        jdbc.update("update tb_private_message set status='DELETED' where message_id=?", sent.get("messageId").asLong());
        mvc.perform(get(path + "/thumbnail").with(receiver)).andExpect(status().isNotFound());
    }

    @Test
    void invalidImageThumbnailRollsBackBothFiles() throws Exception {
        Files.createDirectories(files.resolve("store"));
        long rows = messages.count(), stored = fileCount();
        var out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(16, 16, BufferedImage.TYPE_INT_RGB), "png", out);
        var original = new MockMultipartFile("file", "picture.png", "image/png", out.toByteArray());
        for (var bad : List.of(poster(641), new MockMultipartFile("thumbnail", "bad.jpg", "image/jpeg", new byte[8]),
                new MockMultipartFile("thumbnail", "bad.jpg", "image/jpeg", new byte[256 * 1024 + 1]))) {
            mvc.perform(multipart(base + "/send").file(original).file(bad).with(actor(111, "USER")))
                    .andExpect(jsonPath("$.code").value(500));
        }
        var thumbnail = poster(32);
        tx.executeWithoutResult(status -> {
            service.sendAttachment(new CurrentUser(111L, "USER", "test"), id, original, thumbnail, null);
            status.setRollbackOnly();
        });
        assertThat(messages.count()).isEqualTo(rows);
        assertThat(fileCount()).isEqualTo(stored);
    }

    @Test
    void thumbnailIsReencodedAndBoundToPrivateVideo() throws Exception {
        var video = new MockMultipartFile("file","clip.mp4","video/mp4",clip("clip.mp4"));
        var sender = actor(111,"USER");
        var receiver = actor(222,"USER");
        var legacy = data(mvc.perform(multipart(base+"/send").file(video).with(sender))).get("message");
        assertThat(legacy.path("hasThumbnail").isBoolean()).isTrue();
        assertThat(legacy.path("hasThumbnail").asBoolean()).isFalse();
        mvc.perform(get(base+"/messages/"+legacy.get("messageId")+"/thumbnail").with(receiver))
                .andExpect(status().isNotFound());
        var sent = data(mvc.perform(multipart(base+"/send").file(video).file(poster(640)).with(sender)
                .param("replyToMessageId",legacy.get("messageId").asText()))).get("message");
        assertThat(sent.path("hasThumbnail").asBoolean()).isTrue();
        assertThat(sent.toString()).doesNotContain("thumbnailKey","thumbnailSize");
        assertThat(data(mvc.perform(get(base+"/messages").with(receiver).param("size","1")))
                .at("/list/0/hasThumbnail").asBoolean()).isTrue();
        String path = base+"/messages/"+sent.get("messageId");
        for (var user : List.of(sender, receiver)) {
            var bytes = mvc.perform(get(path+"/thumbnail").with(user)).andExpect(status().isOk())
                    .andExpect(content().contentType("image/jpeg"))
                    .andExpect(header().string("Cache-Control",containsString("no-store")))
                    .andExpect(header().string("X-Content-Type-Options","nosniff"))
                    .andReturn().getResponse().getContentAsByteArray();
            assertThat(ImageIO.read(new ByteArrayInputStream(bytes)).getWidth()).isEqualTo(640);
            assertThat(new String(bytes, java.nio.charset.StandardCharsets.ISO_8859_1)).doesNotContain("discard-trailing-payload");
        }
        mvc.perform(get(path+"/attachment").with(receiver)).andExpect(content().bytes(video.getBytes()));
        mvc.perform(get(path+"/thumbnail")).andExpect(status().isUnauthorized());
        mvc.perform(get(path+"/thumbnail").with(actor(333,"USER"))).andExpect(status().isNotFound());
        mvc.perform(get(path+"/thumbnail").with(actor(222,"ADMIN"))).andExpect(status().isForbidden());
        jdbc.update("update tb_private_message set status='DELETED' where message_id=?",sent.get("messageId").asLong());
        mvc.perform(get(path+"/thumbnail").with(receiver)).andExpect(status().isNotFound());
    }

    @Test
    void invalidThumbnailOrRollbackLeavesNeitherFile() throws Exception {
        Files.createDirectories(files.resolve("store"));
        long rows = messages.count(), stored = fileCount();
        var sender = actor(111,"USER");
        var video = new MockMultipartFile("file","clip.mp4","video/mp4",clip("clip.mp4"));
        var cover = poster(32);
        for (var bad : List.of(poster(641), new MockMultipartFile("thumbnail","bad.jpg","image/jpeg",new byte[8]),
                new MockMultipartFile("thumbnail","bad.jpg","image/jpeg",new byte[256*1024+1]),
                new MockMultipartFile("thumbnail","bad.jpg","image/png",cover.getBytes()))) {
            mvc.perform(multipart(base+"/send").file(video).file(bad).with(sender))
                    .andExpect(jsonPath("$.code").value(500));
        }
        mvc.perform(multipart(base+"/send").file(video).file(cover).file(cover).with(sender))
                .andExpect(jsonPath("$.code").value(400));
        mvc.perform(multipart(base+"/send").file(new MockMultipartFile("file","v.wav","audio/wav",wav(16000)))
                .file(cover).with(sender)).andExpect(jsonPath("$.code").value(500));
        tx.executeWithoutResult(status -> {
            service.sendAttachment(new CurrentUser(111L,"USER","test"),id,video,cover,null);
            status.setRollbackOnly();
        });
        assertThat(messages.count()).isEqualTo(rows);
        assertThat(fileCount()).isEqualTo(stored);
    }

    @Test
    void voiceMigrationGrandfathersOnlyReadHistory() {
        var ds = new org.springframework.jdbc.datasource.DriverManagerDataSource(
                "jdbc:h2:mem:voiceUpgrade;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE","sa","");
        var db = new JdbcTemplate(ds);
        db.execute("create table tb_private_message (message_id bigint primary key, message_type varchar(20), read_status char(1))");
        db.update("insert into tb_private_message values (1,'voice','1'),(2,'voice','0'),(3,'video','1')");
        var flyway = org.flywaydb.core.Flyway.configure().dataSource(ds)
                .baselineOnMigrate(true).baselineVersion("18").target("19").load();
        assertThat(flyway.migrate().migrationsExecuted).isOne();
        db.update("update tb_private_message set read_status='1' where message_id=2");
        assertThat(flyway.migrate().migrationsExecuted).isZero();
        assertThat(db.queryForList("select voice_listened from tb_private_message where thumbnail_key is null " +
                "and thumbnail_size is null order by message_id", Boolean.class)).containsExactly(true,false,false);
    }

    private byte[] wav(int samples) throws Exception {
        var out = new ByteArrayOutputStream();
        var format = new AudioFormat(16_000, 16, 1, true, false);
        var pcm = new ByteArrayInputStream(new byte[samples * 2]);
        try (var audio = new AudioInputStream(pcm, format, samples)) {
            AudioSystem.write(audio, AudioFileFormat.Type.WAVE, out);
        }
        return out.toByteArray();
    }

    @Test
    void privateVoiceRoundTripsWithDurationRepliesAndMemberOnlyPlayback() throws Exception {
        var sender = actor(111,"USER");
        var receiver = actor(222,"USER");
        var text = data(mvc.perform(post(base+"/send").with(receiver).contentType("application/json")
                .content("{\"content\":\"question\"}"))).at("/message/messageId");
        for (int samples : List.of(8000, 16001, 960000)) {
            byte[] bytes = wav(samples);
            var file = new MockMultipartFile("file","voice.wav","audio/wav",bytes);
            var voice = data(mvc.perform(multipart(base+"/send").file(file).with(sender)
                    .param("replyToMessageId",text.asText()).param("durationMs","1"))).get("message");
            assertThat(voice.path("messageType").asText()).isEqualTo("voice");
            assertThat(voice.path("content").asText()).isEqualTo("[语音]");
            assertThat(voice.at("/replyTo/preview").asText()).isEqualTo("question");
            assertThat(voice.at("/attachment/durationMs").asLong()).isEqualTo((samples + 15) / 16);
            assertThat(voice.at("/attachment/size").asLong()).isEqualTo(bytes.length);
            assertThat(voice.at("/attachment/contentType").asText()).isEqualTo("audio/wav");
            assertThat(voice.toString()).doesNotContain("attachmentKey");
            var latest = data(mvc.perform(get(base+"/messages").param("size","1").with(receiver))).at("/list/0");
            assertThat(latest.get("attachment")).isEqualTo(voice.get("attachment"));
            assertThat(chats.findById(id).orElseThrow().getLastMessageContent()).isEqualTo("[语音]");
            String path = base+"/messages/"+voice.get("messageId");
            for (var member : List.of(sender, receiver)) {
                mvc.perform(get(path+"/attachment").with(member)).andExpect(status().isOk())
                        .andExpect(header().string("Cache-Control",containsString("no-store")))
                        .andExpect(header().string("Content-Disposition",containsString("inline")))
                        .andExpect(header().string("X-Content-Type-Options","nosniff"))
                        .andExpect(content().contentType("audio/wav")).andExpect(content().bytes(bytes));
            }
            mvc.perform(get(path+"/attachment")).andExpect(status().isUnauthorized());
            mvc.perform(get(path+"/attachment").with(actor(333,"USER"))).andExpect(status().isNotFound());
            mvc.perform(get(path+"/attachment").with(actor(111,"ADMIN"))).andExpect(status().isForbidden());
            mvc.perform(post(path+"/sticker").with(receiver)).andExpect(jsonPath("$.code").value(500));
            mvc.perform(multipart("/api/messages/stickers").file(file).with(sender))
                    .andExpect(jsonPath("$.code").value(500));
            var quoted = data(mvc.perform(post(base+"/send").with(receiver).contentType("application/json")
                    .content("{\"content\":\"ok\",\"replyToMessageId\":"+voice.get("messageId")+"}")))
                    .at("/message/replyTo");
            assertThat(quoted.path("preview").asText()).isEqualTo("[语音]");
            assertThat(quoted.path("messageType").asText()).isEqualTo("voice");
        }
    }

    @Test
    void rejectsNonCanonicalVoiceWithoutLeavingFilesOrMessages() throws Exception {
        Files.createDirectories(files.resolve("store"));
        long rows = messages.count(), stored = fileCount();
        var sender = actor(111,"USER");
        byte[] good = wav(16000);
        for (int offset : List.of(0, 4, 8, 12, 16, 20, 22, 24, 28, 32, 34, 36, 40)) {
            byte[] bad = good.clone();
            bad[offset] ^= 1;
            mvc.perform(multipart(base+"/send").file(new MockMultipartFile("file","bad.wav","audio/wav",bad))
                    .with(sender)).andExpect(jsonPath("$.code").value(500));
        }
        for (var bad : List.of(wav(7999), wav(960001), new byte[43],
                java.util.Arrays.copyOf(good, good.length - 1), java.util.Arrays.copyOf(good, good.length + 2))) {
            mvc.perform(multipart(base+"/send").file(new MockMultipartFile("file","bad.wav","audio/wav",bad))
                    .with(sender)).andExpect(jsonPath("$.code").value(500));
        }
        for (String type : List.of("audio/mpeg","application/octet-stream","")) {
            mvc.perform(multipart(base+"/send").file(new MockMultipartFile("file","bad.wav",type,good))
                    .with(sender)).andExpect(jsonPath("$.code").value(500));
        }
        mvc.perform(multipart(base+"/send").file(new MockMultipartFile("file","bad.mp3","audio/wav",good))
                .with(sender)).andExpect(jsonPath("$.code").value(500));
        mvc.perform(multipart(base+"/send").file(new MockMultipartFile("file","ok.wav","audio/wav",good))
                .with(actor(111,"ADMIN"))).andExpect(status().isForbidden());
        assertThat(messages.count()).isEqualTo(rows);
        assertThat(fileCount()).isEqualTo(stored);
    }

    @Test
    void imageOnlyForMembersAndNeverViaPublicUpload() throws Exception {
        var out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(2, 3, BufferedImage.TYPE_INT_RGB), "png", out);
        var file = new MockMultipartFile("file","练习.png","image/png",out.toByteArray());
        var msg = data(mvc.perform(multipart(base+"/send").file(file).with(actor(111,"USER")))).get("message");
        assertThat(msg.path("messageType").asText()).isEqualTo("image");
        assertThat(msg.get("attachment").has("durationMs")).isFalse();
        assertThat(msg.at("/attachment/fileName").asText()).isEqualTo("练习.png");
        assertThat(msg.toString()).doesNotContain("attachmentKey");
        String path = base + "/messages/" + msg.get("messageId") + "/attachment";
        for (long user : List.of(111L,222L)) {
            mvc.perform(get(path).with(actor(user,"USER"))).andExpect(status().isOk())
                    .andExpect(header().string("Cache-Control",containsString("no-store")))
                    .andExpect(header().string("Content-Disposition",containsString("inline")))
                    .andExpect(content().contentType("image/png")).andExpect(content().bytes(out.toByteArray()));
        }
        mvc.perform(get(path)).andExpect(status().isUnauthorized());
        mvc.perform(get(path).with(actor(333,"USER"))).andExpect(status().isNotFound());
        mvc.perform(get(path).with(actor(111,"ADMIN"))).andExpect(status().isForbidden());
        mvc.perform(post(base+"/send").with(actor(111,"ADMIN")).contentType("application/json")
                .content("{\"content\":\"blocked\"}")).andExpect(status().isForbidden());
        mvc.perform(get(base+"/messages").with(actor(111,"ADMIN"))).andExpect(status().isForbidden());
        mvc.perform(post(base+"/read").contentType("application/json").content("{}").with(actor(111,"ADMIN")))
                .andExpect(status().isForbidden());
        mvc.perform(multipart(base+"/send").file(file).with(actor(111,"ADMIN"))).andExpect(status().isForbidden());
        mvc.perform(multipart(base+"/send").file(file).with(actor(333,"USER"))).andExpect(jsonPath("$.code").value(500));
        mvc.perform(get(base+"/messages").with(actor(333,"USER"))).andExpect(jsonPath("$.code").value(500));
        String key = messages.findById(msg.get("messageId").asLong()).orElseThrow().getAttachmentKey();
        mvc.perform(get("/upload/" + key)).andExpect(result -> assertThat(result.getResponse().getContentType()).isNotEqualTo("image/png"));
    }

    @Test
    void sameNumberAdminAndUserHaveSeparateInboxesAndCanReplyWithAttachments() throws Exception {
        var user = new com.skatehub.pojo.User();
        user.setUsername("member");
        user.setPassword("synthetic");
        long number = users.save(user).getUserId();
        var admin = actor(number, "ADMIN");
        var member = actor(number, "USER");
        var outsider = actor(number + 1000, "ADMIN");
        String prefix = "/api/messages/conversations";
        String payload = "{\"targetUserId\":" + number + "}";
        var chat = data(mvc.perform(post(prefix).with(admin).contentType("application/json").content(payload)));
        long chatId = chat.get("conversationId").asLong();
        String path = prefix + "/" + chatId;
        assertThat(chat.path("userAId").asLong()).isEqualTo(number);
        assertThat(chat.path("userARole").asText()).isEqualTo("ADMIN");
        assertThat(chat.path("userBId").asLong()).isEqualTo(number);
        assertThat(chat.path("userBRole").asText()).isEqualTo("USER");
        assertThat(data(mvc.perform(post(prefix).with(admin).contentType("application/json").content(payload)))
                .path("conversationId").asLong()).isEqualTo(chatId);
        mvc.perform(post(prefix).with(member).contentType("application/json").content(payload))
                .andExpect(jsonPath("$.code").value(500));
        mvc.perform(post(prefix).with(member).contentType("application/json").content("{\"targetUserId\":-1}"))
                .andExpect(status().isBadRequest());

        var sent = data(mvc.perform(post(path+"/send").with(admin).contentType("application/json")
                .content("{\"content\":\"hello\"}"))).get("message");
        assertThat(sent.path("mine").booleanValue()).isTrue();
        assertThat(sent.path("senderRole").asText()).isEqualTo("ADMIN");
        assertThat(sent.path("receiverRole").asText()).isEqualTo("USER");
        assertThat(sent.path("senderId").asLong()).isEqualTo(number);
        assertThat(sent.path("receiverId").asLong()).isEqualTo(number);
        assertThat(data(mvc.perform(get(path+"/messages").with(member))).at("/list/0/mine").isBoolean()).isTrue();
        assertThat(data(mvc.perform(get(path+"/messages").with(member))).at("/list/0/mine").booleanValue()).isFalse();
        var incoming = data(mvc.perform(get(prefix).with(member).param("unreadOnly","true")
                .param("keyword","管理员"))).at("/list/0");
        assertThat(incoming.path("otherRole").asText()).isEqualTo("ADMIN");
        assertThat(incoming.path("otherUsername").asText()).isEqualTo("管理员");
        assertThat(incoming.path("unreadCount").asLong()).isOne();
        assertThat(data(mvc.perform(get(prefix).with(admin).param("keyword","member")))
                .at("/list/0/otherRole").asText()).isEqualTo("USER");
        String count = "/api/messages/unread-count";
        data(mvc.perform(post(path+"/read").with(admin)));
        assertThat(data(mvc.perform(get(count).with(member))).path("unreadCount").asInt()).isOne();
        assertThat(data(mvc.perform(get(count).with(admin))).path("unreadCount").asInt()).isZero();
        data(mvc.perform(post(path+"/read").with(member)));
        assertThat(data(mvc.perform(get(path+"/messages").with(admin))).at("/list/0/readStatus").asText()).isEqualTo("1");

        var doc = new MockMultipartFile("file","reply.txt","text/plain","reply".getBytes());
        for (var sender : List.of(member,admin)) {
            var receiver = sender == member ? admin : member;
            var reply = data(mvc.perform(multipart(path+"/send").file(doc)
                    .param("replyToMessageId", sent.get("messageId").asText()).with(sender))).get("message");
            assertThat(reply.at("/replyTo/mine").booleanValue()).isEqualTo(sender == admin);
            assertThat(reply.at("/replyTo/preview").asText()).isEqualTo("hello");
            var latest = data(mvc.perform(get(path+"/messages").param("size","1").with(receiver)));
            assertThat(latest.at("/list/0/replyTo/mine").booleanValue()).isEqualTo(receiver == admin);
            assertThat(reply.path("mine").booleanValue()).isTrue();
            String resource = path+"/messages/"+reply.get("messageId")+"/attachment";
            mvc.perform(get(resource).with(receiver)).andExpect(status().isOk()).andExpect(content().bytes(doc.getBytes()));
            mvc.perform(get(resource).with(outsider)).andExpect(status().isForbidden());
            assertThat(data(mvc.perform(get(count).with(receiver))).path("unreadCount").asInt()).isOne();
            data(mvc.perform(post(path+"/read").with(receiver)));
            assertThat(data(mvc.perform(get(count).with(receiver))).path("unreadCount").asInt()).isZero();
        }
        assertThat(data(mvc.perform(get(prefix).with(outsider))).path("list").size()).isZero();
        mvc.perform(get(path+"/messages").with(outsider)).andExpect(status().isForbidden());
        mvc.perform(post(path+"/read").with(outsider)).andExpect(status().isForbidden());
    }

    @Test
    void repliesAreOneLevelAndUnavailableTargetsNeverWriteFilesOrExposeContent() throws Exception {
        var sender = actor(111, "USER");
        var reader = actor(222, "USER");
        String text = "a".repeat(79) + "😀hidden";
        var original = data(mvc.perform(post(base+"/send").with(sender).contentType("application/json")
                .content(json.writeValueAsBytes(java.util.Map.of("content", text))))).get("message");
        assertThat(original.path("replyTo").isNull()).isTrue();
        String mid = original.get("messageId").asText();
        var out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(2, 2, BufferedImage.TYPE_INT_RGB), "png", out);
        var png = new MockMultipartFile("file","sticker.png","image/png",out.toByteArray());
        var sticker = data(mvc.perform(multipart(base+"/send").file(png)
                .param("replyToMessageId",mid).with(reader))).get("message");
        assertThat(sticker.at("/replyTo/preview").asText()).isEqualTo("a".repeat(79) + "😀…");
        assertThat(sticker.at("/replyTo/mine").asBoolean()).isFalse();
        var file = new MockMultipartFile("file","notes.txt","text/plain","notes".getBytes());
        var doc = data(mvc.perform(multipart(base+"/send").file(file)
                .param("replyToMessageId",sticker.get("messageId").asText()).with(sender))).get("message");
        assertThat(doc.at("/replyTo/preview").asText()).isEqualTo("[图片]");
        assertThat(doc.get("replyTo").size()).isEqualTo(5);
        String body = "{\"content\":\"ok\",\"replyToMessageId\":" + doc.get("messageId") + "}";
        var reply = data(mvc.perform(post(base+"/send").with(reader).contentType("application/json")
                .content(body))).at("/message/replyTo");
        assertThat(reply.path("preview").asText()).isEqualTo("[文件] notes.txt");
        assertThat(reply.path("available").asBoolean()).isTrue();
        assertThat(reply.toString()).doesNotContain("attachment", "replyTo", "hidden");
        assertThat(data(mvc.perform(get(base+"/messages").param("size","1").with(reader)))
                .at("/list/0/replyTo")).isEqualTo(reply);
        var history = get(base).param("size","1").param("beforeMessageId",doc.get("messageId").asText());
        assertThat(data(mvc.perform(history.with(sender))).at("/list/0/replyTo/mine").asBoolean()).isTrue();

        var other = new PrivateConversation();
        other.setUserAId(111L);
        other.setUserBId(333L);
        String otherPath = "/api/messages/conversations/" + chats.save(other).getConversationId();
        jdbc.update("update tb_private_message set status='DELETED' where message_id=?", Long.valueOf(mid));
        var page = data(mvc.perform(get(base+"/messages").with(reader)));
        assertThat(page.toString()).doesNotContain("hidden");
        var unavailable = data(mvc.perform(history.with(sender))).at("/list/0/replyTo");
        assertThat(unavailable).isEqualTo(json.readTree("{\"available\":false}"));
        long rows = messages.count(), filesBefore = fileCount();
        for (String target : List.of(mid, "0", "-1", "999999999", doc.get("messageId").asText())) {
            String path = target.equals(doc.get("messageId").asText()) ? otherPath : base;
            mvc.perform(post(path+"/send").with(sender).contentType("application/json")
                    .content("{\"content\":\"ok\",\"replyToMessageId\":" + target + "}"))
                    .andExpect(jsonPath("$.code").value(500)).andExpect(jsonPath("$.message").value("引用的消息不可用"));
            mvc.perform(multipart(path+"/send").file(png).param("replyToMessageId",target).with(sender))
                    .andExpect(jsonPath("$.code").value(500)).andExpect(jsonPath("$.message").value("引用的消息不可用"));
        }
        assertThat(messages.count()).isEqualTo(rows);
        assertThat(fileCount()).isEqualTo(filesBefore);
    }

    @Test
    void privateStickersAreIndependentOfMessagesAndSeparatedByRole() throws Exception {
        String root = "/api/messages/stickers";
        var owner = actor(222, "USER");
        var admin = actor(222, "ADMIN");
        var out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(3, 4, BufferedImage.TYPE_INT_RGB), "jpeg", out);
        var jpeg = new MockMultipartFile("file","face.jpg","image/jpeg",out.toByteArray());
        var sent = data(mvc.perform(multipart(base+"/send").file(jpeg).with(actor(111,"USER")))).get("message");
        String source = base+"/messages/"+sent.get("messageId");
        long before = fileCount();
        mvc.perform(post(source+"/sticker").with(admin)).andExpect(status().isForbidden());
        mvc.perform(post(source+"/sticker").with(actor(333,"USER"))).andExpect(jsonPath("$.code").value(500));
        var collected = data(mvc.perform(post(source+"/sticker").with(owner)));
        String item = root+"/"+collected.get("stickerId");
        assertThat(collected.size()).isEqualTo(5);
        assertThat(collected.path("contentType").asText()).isEqualTo("image/jpeg");
        assertThat(data(mvc.perform(get(root).with(owner))).at("/list/0")).isEqualTo(collected);
        assertThat(data(mvc.perform(get(root).with(admin))).get("list").size()).isZero();
        mvc.perform(get(root)).andExpect(status().isUnauthorized());
        mvc.perform(get(item+"/image").with(admin)).andExpect(status().isNotFound());
        mvc.perform(delete(item).with(admin)).andExpect(jsonPath("$.code").value(500));
        mvc.perform(get(item+"/image").with(owner)).andExpect(status().isOk())
                .andExpect(header().string("Cache-Control",containsString("no-store")))
                .andExpect(content().bytes(jpeg.getBytes()));
        mvc.perform(multipart(root).file(jpeg).with(owner)).andExpect(jsonPath("$.message").value("该表情已添加"));
        mvc.perform(post(source+"/sticker").with(owner)).andExpect(jsonPath("$.message").value("该表情已添加"));
        var text = new MockMultipartFile("file","a.txt","text/plain","abc".getBytes());
        mvc.perform(multipart(root).file(text).with(owner)).andExpect(jsonPath("$.code").value(500));
        var doc = data(mvc.perform(multipart(base+"/send").file(text).with(owner))).at("/message/messageId");
        mvc.perform(post(base+"/messages/"+doc+"/sticker").with(owner)).andExpect(jsonPath("$.code").value(500));
        assertThat(fileCount()).isEqualTo(before + 2);
        var local = data(mvc.perform(multipart(root).file(jpeg).with(admin)));
        var resend = data(mvc.perform(multipart(base+"/send").file(jpeg).with(owner)
                .param("replyToMessageId",sent.get("messageId").asText()))).get("message");
        assertThat(resend.at("/replyTo/preview").asText()).isEqualTo("[图片]");
        data(mvc.perform(delete(item).with(owner)));
        mvc.perform(get(item+"/image").with(owner)).andExpect(status().isNotFound());
        assertThat(fileCount()).isEqualTo(before + 3);
        mvc.perform(get(root+"/"+local.get("stickerId")+"/image").with(admin)).andExpect(content().bytes(jpeg.getBytes()));
        for (String path : List.of(source, base+"/messages/"+resend.get("messageId"))) {
            mvc.perform(get(path+"/attachment").with(owner)).andExpect(content().bytes(jpeg.getBytes()));
        }
        jdbc.update("update tb_private_message set status='DELETED' where message_id=?",sent.get("messageId").asLong());
        mvc.perform(post(source+"/sticker").with(owner)).andExpect(jsonPath("$.code").value(500));
    }

    @Test
    void stickerCapacityCanBeReusedAfterRemoval() throws Exception {
        String root = "/api/messages/stickers";
        var owner = actor(567,"USER");
        var image = new BufferedImage(2, 2, BufferedImage.TYPE_INT_RGB);
        for (int i = 0; i <= 100; i++) {
            image.setRGB(0, 0, i);
            var out = new ByteArrayOutputStream();
            ImageIO.write(image, "png", out);
            var png = new MockMultipartFile("file","face.png","image/png",out.toByteArray());
            if (i == 100) {
                var list = data(mvc.perform(get(root).with(owner)));
                assertThat(list.path("limit").asInt()).isEqualTo(100);
                assertThat(list.path("list").size()).isEqualTo(100);
                mvc.perform(multipart(root).file(png).with(owner)).andExpect(jsonPath("$.message").value("常用表情已满"));
                data(mvc.perform(delete(root+"/"+list.at("/list/8/stickerId")).with(owner)));
            }
            data(mvc.perform(multipart(root).file(png).with(owner)));
        }
        assertThat(data(mvc.perform(get(root).with(owner))).path("list").size()).isEqualTo(100);
    }

    @Test
    void replyAndStickerMigrationsPreserveLegacyRows() {
        var ds = new org.springframework.jdbc.datasource.DriverManagerDataSource(
                "jdbc:h2:mem:pmUpgrade;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE", "sa", "");
        var db = new JdbcTemplate(ds);
        db.execute("create table tb_private_message (message_id bigint primary key, content varchar(1000))");
        db.update("insert into tb_private_message values (10,'legacy')");
        var flyway = org.flywaydb.core.Flyway.configure().dataSource(ds)
                .baselineOnMigrate(true).baselineVersion("16").target("18").load();
        assertThat(flyway.migrate().migrationsExecuted).isEqualTo(2);
        assertThat(db.queryForObject("select content from tb_private_message where reply_to_message_id is null",
                String.class)).isEqualTo("legacy");
        assertThat(db.queryForObject("select count(*) from tb_private_sticker", Long.class)).isZero();
        assertThat(flyway.migrate().migrationsExecuted).isZero();
    }

    @Test
    void documentDownloadAndRollback() throws Exception {
        var file = new MockMultipartFile("file","训练.txt","text/plain","notes".getBytes());
        var sent = data(mvc.perform(multipart(base+"/send").file(file).with(actor(222,"USER")))).get("message");
        mvc.perform(get(base+"/messages/"+sent.get("messageId")+"/attachment").with(actor(111,"USER")))
                .andExpect(status().isOk()).andExpect(content().contentType("application/octet-stream"))
                .andExpect(header().string("Content-Disposition",containsString("attachment")))
                .andExpect(header().string("X-Content-Type-Options","nosniff")).andExpect(content().bytes(file.getBytes()));
        long count = messages.count();
        long stored = fileCount();
        tx.executeWithoutResult(status -> {
            service.sendAttachment(new CurrentUser(111L,"USER","test"),id,file,null,null);
            status.setRollbackOnly();
        });
        for (var bad : List.of(new MockMultipartFile("file","../notes.txt","text/plain",file.getBytes()),
                new MockMultipartFile("file","notes.png","image/png",file.getBytes()),
                new MockMultipartFile("file","notes.pdf","application/pdf",file.getBytes()),
                new MockMultipartFile("file","notes.txt","text/plain","<script>".getBytes()))) {
            mvc.perform(multipart(base+"/send").file(bad).with(actor(111,"USER"))).andExpect(jsonPath("$.code").value(500));
        }
        mvc.perform(multipart(base+"/send").file(file).file(file).with(actor(111,"USER")))
                .andExpect(jsonPath("$.code").value(400));
        assertThat(messages.count()).isEqualTo(count);
        assertThat(fileCount()).isEqualTo(stored);
    }

    @Test
    void acceptsOrdinaryZipAndRejectsUnsafeOrMislabeledArchives() throws Exception {
        byte[] zip = zip("资料/练习.txt", "notes".getBytes());
        var file = new MockMultipartFile("file","练习.zip","application/zip",zip);
        var sent = data(mvc.perform(multipart(base+"/send").file(file).with(actor(111,"USER")))).get("message");
        mvc.perform(get(base+"/messages/"+sent.get("messageId")+"/attachment").with(actor(222,"USER")))
                .andExpect(status().isOk()).andExpect(content().bytes(zip));
        long count = fileCount();
        for (var bad : List.of(zip("file.exe",new byte[1]), zip("../outside.txt",new byte[1]), zip("nested.zip",zip))) {
            mvc.perform(multipart(base+"/send").file(new MockMultipartFile("file","bad.zip","application/zip",bad))
                    .with(actor(111,"USER"))).andExpect(jsonPath("$.code").value(500));
        }
        mvc.perform(multipart(base+"/send").file(new MockMultipartFile("file","bad.docx","application/zip",zip))
                .with(actor(111,"USER"))).andExpect(jsonPath("$.code").value(500));
        assertThat(fileCount()).isEqualTo(count);
    }

    private byte[] zip(String name, byte[] data) throws Exception {
        var bytes = new ByteArrayOutputStream();
        try (var out = new java.util.zip.ZipOutputStream(bytes)) {
            out.putNextEntry(new java.util.zip.ZipEntry(name));
            out.write(data);
        }
        return bytes.toByteArray();
    }

    @Test
    void unavailableStorageAndOversizeDoNotCreateMessages() throws Exception {
        long count = messages.count();
        var blocked = Files.createTempFile(files, "blocked", ".tmp");
        var broken = new PrivateMessageService(chats, messages, users, new PrivateAttachmentStorage(blocked.toString()));
        var small = new MockMultipartFile("file","a.txt","text/plain","a".getBytes());
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> tx.executeWithoutResult(status ->
                broken.sendAttachment(new CurrentUser(111L,"USER","test"),id,small,null,null)))
                .isInstanceOf(com.skatehub.util.BizException.class).hasMessageContaining("保存失败");
        var oversized = new MockMultipartFile("file","big.txt","text/plain",new byte[]{1}) {
            @Override public long getSize() { return 20L * 1024 * 1024 + 1; }
        };
        mvc.perform(multipart(base+"/send").file(oversized).with(actor(111,"USER")))
                .andExpect(jsonPath("$.code").value(500));
        var oversizedImage = new MockMultipartFile("file","big.png","image/png",new byte[]{1}) {
            @Override public long getSize() { return 10L * 1024 * 1024 + 1; }
        };
        mvc.perform(multipart(base+"/send").file(oversizedImage).with(actor(111,"USER")))
                .andExpect(jsonPath("$.code").value(500));
        assertThat(messages.count()).isEqualTo(count);
    }

    private long fileCount() throws Exception {
        try (var stream = Files.list(files.resolve("store"))) {
            return stream.count();
        }
    }
}
