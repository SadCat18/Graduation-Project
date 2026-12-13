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

    @Test
    void imageOnlyForMembersAndNeverViaPublicUpload() throws Exception {
        var out = new ByteArrayOutputStream();
        ImageIO.write(new BufferedImage(2, 3, BufferedImage.TYPE_INT_RGB), "png", out);
        var file = new MockMultipartFile("file","练习.png","image/png",out.toByteArray());
        var msg = data(mvc.perform(multipart(base+"/send").file(file).with(actor(111,"USER")))).get("message");
        assertThat(msg.path("messageType").asText()).isEqualTo("image");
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
            var reply = data(mvc.perform(multipart(path+"/send").file(doc).with(sender))).get("message");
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
            service.sendAttachment(new CurrentUser(111L,"USER","test"),id,file);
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
                broken.sendAttachment(new CurrentUser(111L,"USER","test"),id,small)))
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
