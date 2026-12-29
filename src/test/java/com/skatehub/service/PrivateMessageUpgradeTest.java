package com.skatehub.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.skatehub.board.entity.BoardPlanSnapshot;
import com.skatehub.board.repository.BoardPlanSnapshotRepository;
import com.skatehub.dao.*;
import com.skatehub.pojo.*;
import com.skatehub.pojo.message.MessageSendRequest;
import com.skatehub.pojo.message.PrivateMessageSendResponse;
import com.skatehub.pojo.message.PrivateMessageTime;
import com.skatehub.util.BizException;
import com.skatehub.util.CurrentUser;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.authentication;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(classes = com.skatehub.SkateHubApplication.class, properties = {
        "spring.autoconfigure.exclude=org.springframework.boot.autoconfigure.security.servlet.UserDetailsServiceAutoConfiguration",
        "spring.config.location=optional:classpath:private-message-isolated.properties",
        "spring.datasource.url=jdbc:h2:mem:pmupgrade;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE",
        "spring.datasource.driver-class-name=org.h2.Driver",
        "spring.datasource.username=sa",
        "spring.datasource.password=",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "spring.flyway.enabled=false",
        "spring.jpa.open-in-view=false",
        "jwt.secret=isolated-private-message-upgrade-tests-2026",
        "jwt.expiration-hours=1",
        "spring.data.redis.repositories.enabled=false",
        "news-sync.enabled=false",
        "logging.level.root=WARN"
})
@AutoConfigureMockMvc
class PrivateMessageUpgradeTest {

    @TempDir
    static Path tempDir;

    @DynamicPropertySource
    static void storage(DynamicPropertyRegistry properties) {
        properties.add("PRIVATE_MESSAGE_DIR", () -> tempDir.resolve("pm-upgrade-store").toString());
    }

    @Autowired MockMvc mvc;
    @Autowired ObjectMapper objectMapper;
    @Autowired UserRepository userRepository;
    @Autowired AdminRepository adminRepository;
    @Autowired UserFollowRepository followRepository;
    @Autowired PrivateConversationRepository conversationRepository;
    @Autowired PrivateMessageRepository messageRepository;
    @Autowired PrivateConversationPrefRepository prefRepository;
    @Autowired PrivateMessageReactionRepository reactionRepository;
    @Autowired PrivateMessageStarRepository starRepository;
    @Autowired PrivateQuickReplyRepository quickReplyRepository;
    @Autowired PrivateBlockRepository blockRepository;
    @Autowired PrivateUserSettingRepository settingRepository;
    @Autowired PrivateStickerRepository stickerRepository;
    @Autowired ReportRecordRepository reportRecordRepository;
    @Autowired BoardPlanSnapshotRepository boardPlanSnapshotRepository;
    @Autowired PrivateMessageSseService sseService;
    @Autowired PrivateMessageService pmService;
    @Autowired PrivateMessageUpgradeService upgradeService;
    @Autowired ReportService reportService;
    @Autowired TransactionTemplate transactionTemplate;

    private User alice;
    private User bob;
    private User carol;
    private Long convAB;
    private Long convAC;

    @BeforeEach
    void setup() {
        reportRecordRepository.deleteAll();
        starRepository.deleteAll();
        reactionRepository.deleteAll();
        prefRepository.deleteAll();
        quickReplyRepository.deleteAll();
        blockRepository.deleteAll();
        settingRepository.deleteAll();
        stickerRepository.deleteAll();
        boardPlanSnapshotRepository.deleteAll();
        followRepository.deleteAll();
        messageRepository.deleteAll();
        conversationRepository.deleteAll();
        userRepository.deleteAll();
        adminRepository.deleteAll();

        alice = createUser("alice_pm", "street");
        bob = createUser("bob_pm", "cruiser");
        carol = createUser("carol_pm", "bowl");

        convAB = createConv(alice.getUserId(), bob.getUserId());
        convAC = createConv(alice.getUserId(), carol.getUserId());
    }

    private User createUser(String username, String style) {
        User u = new User();
        u.setUsername(username);
        u.setPassword("$2a$10$dummyhashdummyhashdummyhashdummyhashdummyhashdummyhashdu");
        u.setStatus("0");
        u.setSkateStyle(style);
        return userRepository.save(u);
    }

    private void makeMutual(User u1, User u2) {
        UserFollow f1 = new UserFollow();
        f1.setFollowerId(u1.getUserId());
        f1.setFolloweeId(u2.getUserId());
        f1.setStatus("1");
        followRepository.save(f1);
        UserFollow f2 = new UserFollow();
        f2.setFollowerId(u2.getUserId());
        f2.setFolloweeId(u1.getUserId());
        f2.setStatus("1");
        followRepository.save(f2);
    }

    private Long createConv(Long u1, Long u2) {
        PrivateConversation c = new PrivateConversation();
        c.setUserAId(Math.min(u1, u2));
        c.setUserBId(Math.max(u1, u2));
        return conversationRepository.save(c).getConversationId();
    }

    private RequestPostProcessor asUser(User u) {
        return authentication(new UsernamePasswordAuthenticationToken(
                new CurrentUser(u.getUserId(), "USER", u.getUsername()),
                null,
                List.of(new SimpleGrantedAuthority("ROLE_USER"))));
    }

    private RequestPostProcessor asAdmin(Long adminId, String account) {
        return authentication(new UsernamePasswordAuthenticationToken(
                new CurrentUser(adminId, "ADMIN", account),
                null,
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN"))));
    }

    @Test
    void strangerLimit_defaultsToLimitedWithoutSettingRow_enforcesConcurrency_andLiftsOnReplyOrMutual() throws Exception {
        // Bob has NO row in tb_private_user_setting, yet GET /settings displays LIMITED
        assertThat(settingRepository.findById(bob.getUserId())).isEmpty();
        mvc.perform(get("/api/messages/settings").with(asUser(bob)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.allowStrangerMode").value("LIMITED"));

        // Without setting row, attachment/sticker to stranger MUST be rejected immediately
        mvc.perform(post("/api/messages/conversations/" + convAB + "/send").with(asUser(alice))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"messageType\":\"sticker\",\"payload\":{\"source\":\"builtin\",\"pack\":\"skate-life\",\"key\":\"ollie_clean\",\"label\":\"稳起跳\"}}"))
                .andExpect(jsonPath("$.code").value(500));

        // Send 2 ice-breaker messages -> 1 slot left
        for (int i = 1; i <= 2; i++) {
            mvc.perform(post("/api/messages/conversations/" + convAB + "/send").with(asUser(alice))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"content\":\"hello " + i + "\"}"))
                    .andExpect(jsonPath("$.code").value(200));
        }

        // Concurrent sends competing for the 3rd (last) slot -> exactly 1 succeeds, 1 rejected
        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch ready = new CountDownLatch(2);
        CountDownLatch start = new CountDownLatch(1);
        Callable<Boolean> sendTask = () -> {
            ready.countDown();
            start.await(5, TimeUnit.SECONDS);
            try {
                MessageSendRequest req = new MessageSendRequest();
                req.setContent("race-slot-3");
                pmService.sendMessage(new CurrentUser(alice.getUserId(), "USER", alice.getUsername()), convAB, req);
                return true;
            } catch (BizException expected) {
                return false;
            }
        };
        Future<Boolean> r1 = pool.submit(sendTask);
        Future<Boolean> r2 = pool.submit(sendTask);
        ready.await(5, TimeUnit.SECONDS);
        start.countDown();
        int successes = (r1.get(10, TimeUnit.SECONDS) ? 1 : 0) + (r2.get(10, TimeUnit.SECONDS) ? 1 : 0);
        pool.shutdownNow();
        assertThat(successes).isEqualTo(1);
        assertThat(messageRepository.countByConversationIdAndSenderIdAndStatus(convAB, alice.getUserId(), "NORMAL")).isEqualTo(3);

        // 4th message rejected before Bob replies
        mvc.perform(post("/api/messages/conversations/" + convAB + "/send").with(asUser(alice))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"content\":\"hello 4\"}"))
                .andExpect(jsonPath("$.code").value(500));

        // Bob replies once -> stranger limit lifted
        mvc.perform(post("/api/messages/conversations/" + convAB + "/send").with(asUser(bob))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"content\":\"hey! welcome\"}"))
                .andExpect(jsonPath("$.code").value(200));

        mvc.perform(post("/api/messages/conversations/" + convAB + "/send").with(asUser(alice))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"content\":\"hello 4 after reply\"}"))
                .andExpect(jsonPath("$.code").value(200));

        // Explicit MUTUAL_ONLY blocks stranger until mutual follow
        mvc.perform(put("/api/messages/settings").with(asUser(carol))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"allowStrangerMode\":\"MUTUAL_ONLY\"}"))
                .andExpect(status().isOk());
        mvc.perform(post("/api/messages/conversations/" + convAC + "/send").with(asUser(alice))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"content\":\"hi carol\"}"))
                .andExpect(jsonPath("$.code").value(500));

        makeMutual(alice, carol);
        mvc.perform(post("/api/messages/conversations/" + convAC + "/send").with(asUser(alice))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"content\":\"hi mutual carol\"}"))
                .andExpect(jsonPath("$.code").value(200));
    }

    @Test
    @SuppressWarnings("unchecked")
    void sseNotifications_neverPublishOnRollback_andPublishOnceAfterCommit() {
        makeMutual(alice, bob);
        CurrentUser aliceActor = new CurrentUser(alice.getUserId(), "USER", alice.getUsername());
        CurrentUser bobActor = new CurrentUser(bob.getUserId(), "USER", bob.getUsername());

        AtomicInteger delivered = new AtomicInteger();
        AtomicBoolean sawActiveTxDuringSend = new AtomicBoolean(false);
        var emitters = (Map<Long, Deque<SseEmitter>>) ReflectionTestUtils.getField(sseService, "emitters");
        Deque<SseEmitter> queue = new ConcurrentLinkedDeque<>();
        emitters.put(bob.getUserId(), queue);
        queue.add(new SseEmitter() {
            @Override
            public void send(SseEmitter.SseEventBuilder builder) {
                delivered.incrementAndGet();
                if (TransactionSynchronizationManager.isActualTransactionActive()) {
                    sawActiveTxDuringSend.set(true);
                }
            }
        });
        try {
            // Forced rollback MUST emit zero notifications and persist zero rows
            MessageSendRequest req = new MessageSendRequest();
            req.setContent("rollback-probe");
            long beforeCount = messageRepository.count();
            transactionTemplate.executeWithoutResult(status -> {
                pmService.sendMessage(aliceActor, convAB, req);
                status.setRollbackOnly();
            });
            assertThat(messageRepository.count()).isEqualTo(beforeCount);
            assertThat(delivered.get()).isEqualTo(0);

            // Committed send MUST emit exactly once AFTER transaction commits
            var sent = pmService.sendMessage(aliceActor, convAB, req);
            assertThat(messageRepository.count()).isEqualTo(beforeCount + 1);
            assertThat(delivered.get()).isEqualTo(1);
            assertThat(sawActiveTxDuringSend.get()).isFalse();

            // Rollback on reaction MUST emit zero notifications
            long mid = sent.getMessage().getMessageId();
            transactionTemplate.executeWithoutResult(status -> {
                upgradeService.toggleReaction(aliceActor, convAB, mid, "🛹");
                status.setRollbackOnly();
            });
            assertThat(delivered.get()).isEqualTo(1);

            // Committed reaction emits once
            upgradeService.toggleReaction(aliceActor, convAB, mid, "🛹");
            assertThat(delivered.get()).isEqualTo(2);

            // Rollback on markRead emits zero; commit emits once (subscribe Alice)
            AtomicInteger aliceDelivered = new AtomicInteger();
            Deque<SseEmitter> aliceQ = new ConcurrentLinkedDeque<>();
            emitters.put(alice.getUserId(), aliceQ);
            aliceQ.add(new SseEmitter() {
                @Override
                public void send(SseEmitter.SseEventBuilder builder) {
                    aliceDelivered.incrementAndGet();
                }
            });
            transactionTemplate.executeWithoutResult(status -> {
                pmService.markRead(bobActor, convAB, mid);
                status.setRollbackOnly();
            });
            assertThat(aliceDelivered.get()).isEqualTo(0);
            pmService.markRead(bobActor, convAB, mid);
            assertThat(aliceDelivered.get()).isEqualTo(1);
        } finally {
            emitters.remove(bob.getUserId());
            emitters.remove(alice.getUserId());
        }
    }

    @Test
    void reportMessage_isolatesSameNumericIdAdminFromUser_andRejectsFakeDeleteDisposal() throws Exception {
        // Create an Admin whose adminId collides with alice.getUserId()!
        Admin admin = new Admin();
        admin.setAccount("pm_admin_same_id");
        admin.setPassword("$2a$10$dummyhashdummyhashdummyhashdummyhashdummyhashdummyhashdu");
        admin.setRole("1");
        admin = adminRepository.save(admin);

        // Ensure mapped member user exists for admin (distinct from alice!)
        User adminMember = new User();
        adminMember.setUsername("admin_mapped_member");
        adminMember.setPassword("$2a$10$dummyhashdummyhashdummyhashdummyhashdummyhashdummyhashdu");
        adminMember.setStatus("0");
        adminMember.setManagedAdminId(admin.getAdminId());
        adminMember = userRepository.save(adminMember);

        // Conversation between ADMIN (-adminId) and Bob (+bobId)
        Long adminConvId = createConv(-admin.getAdminId(), bob.getUserId());
        String sendResp = mvc.perform(post("/api/messages/conversations/" + adminConvId + "/send").with(asUser(bob))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"content\":\"spam to admin\"}"))
                .andExpect(jsonPath("$.code").value(200))
                .andReturn().getResponse().getContentAsString();
        long msgId = objectMapper.readTree(sendResp).path("data").path("message").path("messageId").asLong();

        // Admin reports Bob's message -> MUST record adminMember.getUserId(), NOT admin.getAdminId()
        String reportResp = mvc.perform(post("/api/messages/conversations/" + adminConvId + "/messages/" + msgId + "/report")
                        .with(asAdmin(admin.getAdminId(), admin.getAccount()))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"广告\",\"detail\":\"同号隔离验证\"}"))
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.userId").value(adminMember.getUserId()))
                .andExpect(jsonPath("$.data.targetType").value("PRIVATE_MESSAGE"))
                .andReturn().getResponse().getContentAsString();
        long reportId = objectMapper.readTree(reportResp).path("data").path("reportId").asLong();

        // Admin disposal: deleteReportedTarget MUST fail for PRIVATE_MESSAGE (never fake "已删除违规内容")
        CurrentUser adminCurrent = new CurrentUser(admin.getAdminId(), "ADMIN", admin.getAccount());
        assertThatThrownBy(() -> reportService.deleteReportedTarget(reportId, adminCurrent))
                .isInstanceOf(BizException.class)
                .hasMessageContaining("不支持删除原消息");
        assertThat(reportRecordRepository.findById(reportId).orElseThrow().getStatus()).isEqualTo("0");

        // Proper handle() records status=1 and reads back accurately with mapped reporterName
        reportService.handle(reportId, adminCurrent, "1", "已核实并警告发送者");
        var adminRows = reportService.adminList("1", "PRIVATE_MESSAGE", null, null);
        assertThat(adminRows).hasSize(1);
        assertThat(adminRows.get(0).get("reporterName")).isEqualTo("admin_mapped_member");
        assertThat(adminRows.get(0).get("handleNote")).isEqualTo("已核实并警告发送者");
        assertThat(adminRows.get(0).get("targetTitle")).isEqualTo("私信消息 #" + msgId);
    }

    @Test
    void blockAndUnblock_preventsMessagesBothWays() throws Exception {
        makeMutual(alice, bob);
        mvc.perform(post("/api/messages/blocks/" + bob.getUserId()).with(asUser(alice)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200));

        mvc.perform(get("/api/messages/blocks").with(asUser(alice)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1));

        mvc.perform(post("/api/messages/conversations/" + convAB + "/send").with(asUser(alice))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"content\":\"blocked test\"}"))
                .andExpect(jsonPath("$.code").value(500));
        mvc.perform(post("/api/messages/conversations/" + convAB + "/send").with(asUser(bob))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"content\":\"blocked test\"}"))
                .andExpect(jsonPath("$.code").value(500));

        mvc.perform(delete("/api/messages/blocks/" + bob.getUserId()).with(asUser(alice)))
                .andExpect(jsonPath("$.code").value(200));
        mvc.perform(post("/api/messages/conversations/" + convAB + "/send").with(asUser(bob))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"content\":\"unblocked\"}"))
                .andExpect(jsonPath("$.code").value(200));
    }

    @Test
    void reactions_meetupCardActionIdempotent_andNudgeCooldown() throws Exception {
        makeMutual(alice, bob);
        String cardBody = objectMapper.writeValueAsString(Map.of(
                "messageType", "card",
                "payload", Map.of(
                        "cardType", "meetup",
                        "title", "周五滨江夜滑",
                        "time", "周五 19:30",
                        "placeName", "滨江滑板场",
                        "note", "练 OLLIE"
                )
        ));
        String sendResp = mvc.perform(post("/api/messages/conversations/" + convAB + "/send").with(asUser(alice))
                        .contentType(MediaType.APPLICATION_JSON).content(cardBody))
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.message.payload.status").value("PENDING"))
                .andReturn().getResponse().getContentAsString();
        long msgId = objectMapper.readTree(sendResp).path("data").path("message").path("messageId").asLong();

        // Sender cannot respond
        mvc.perform(post("/api/messages/conversations/" + convAB + "/messages/" + msgId + "/card-action").with(asUser(alice))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"action\":\"ACCEPTED\"}"))
                .andExpect(jsonPath("$.code").value(500));

        // Invitee accepts; repeated identical action is idempotent (same respondedAt)
        String firstAct = mvc.perform(post("/api/messages/conversations/" + convAB + "/messages/" + msgId + "/card-action").with(asUser(bob))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"action\":\"ACCEPTED\"}"))
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.payload.status").value("ACCEPTED"))
                .andReturn().getResponse().getContentAsString();
        String firstAt = objectMapper.readTree(firstAct).path("data").path("payload").path("respondedAt").asText();

        String secondAct = mvc.perform(post("/api/messages/conversations/" + convAB + "/messages/" + msgId + "/card-action").with(asUser(bob))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"action\":\"ACCEPTED\"}"))
                .andExpect(jsonPath("$.code").value(200))
                .andReturn().getResponse().getContentAsString();
        assertThat(objectMapper.readTree(secondAct).path("data").path("payload").path("respondedAt").asText()).isEqualTo(firstAt);

        // Reactions
        mvc.perform(put("/api/messages/conversations/" + convAB + "/messages/" + msgId + "/reaction").with(asUser(bob))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"emoji\":\"🛹\"}"))
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data[0].emoji").value("🛹"));
        mvc.perform(put("/api/messages/conversations/" + convAB + "/messages/" + msgId + "/reaction").with(asUser(bob))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"emoji\":\"🔥\"}"))
                .andExpect(jsonPath("$.data[0].emoji").value("🔥"));
        mvc.perform(put("/api/messages/conversations/" + convAB + "/messages/" + msgId + "/reaction").with(asUser(bob))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"emoji\":\"🔥\"}"))
                .andExpect(jsonPath("$.data.length()").value(0));
        mvc.perform(put("/api/messages/conversations/" + convAB + "/messages/" + msgId + "/reaction").with(asUser(bob))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"emoji\":\"💣\"}"))
                .andExpect(jsonPath("$.code").value(500));

        // Nudge with custom suffix + 30s cooldown
        mvc.perform(put("/api/messages/settings").with(asUser(bob))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"nudgeSuffix\":\"的轴承\"}"))
                .andExpect(jsonPath("$.code").value(200));
        mvc.perform(post("/api/messages/conversations/" + convAB + "/nudge").with(asUser(alice)))
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.message.content").value("alice_pm 拍了拍 bob_pm的轴承"));
        mvc.perform(post("/api/messages/conversations/" + convAB + "/nudge").with(asUser(alice)))
                .andExpect(jsonPath("$.code").value(500));
    }

    @Test
    void gifAndWebp_validationAndPersonalStickerSendAndDeleteResilience() throws Exception {
        makeMutual(alice, bob);
        byte[] validGif = buildSimpleGif(32, 32, 2);
        MockMultipartFile gifFile = new MockMultipartFile("file", "ollie.gif", "image/gif", validGif);
        String uploadResp = mvc.perform(multipart("/api/messages/stickers").file(gifFile).with(asUser(alice)))
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.contentType").value("image/gif"))
                .andReturn().getResponse().getContentAsString();
        long stickerId = objectMapper.readTree(uploadResp).path("data").path("stickerId").asLong();

        mvc.perform(patch("/api/messages/stickers/" + stickerId).with(asUser(alice))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"pinToTop\":true,\"label\":\"起飞\"}"))
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.label").value("起飞"));

        String sendStickerResp = mvc.perform(post("/api/messages/conversations/" + convAB + "/send").with(asUser(alice))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"messageType\":\"sticker\",\"payload\":{\"source\":\"personal\",\"stickerId\":" + stickerId + "}}"))
                .andExpect(jsonPath("$.code").value(200))
                .andReturn().getResponse().getContentAsString();
        long stickerMsgId = objectMapper.readTree(sendStickerResp).path("data").path("message").path("messageId").asLong();

        mvc.perform(delete("/api/messages/stickers/" + stickerId).with(asUser(alice)))
                .andExpect(jsonPath("$.code").value(200));
        mvc.perform(get("/api/messages/conversations/" + convAB + "/messages/" + stickerMsgId + "/attachment").with(asUser(bob)))
                .andExpect(status().isOk())
                .andExpect(content().contentType("image/gif"));

        // Oversized pixel GIF & frame bomb rejected
        mvc.perform(multipart("/api/messages/stickers")
                        .file(new MockMultipartFile("file", "huge.gif", "image/gif", buildSimpleGif(3000, 32, 1)))
                        .with(asUser(alice)))
                .andExpect(jsonPath("$.code").value(500));
        mvc.perform(multipart("/api/messages/stickers")
                        .file(new MockMultipartFile("file", "bomb.gif", "image/gif", buildSimpleGif(8, 8, 125)))
                        .with(asUser(alice)))
                .andExpect(jsonPath("$.code").value(500));

        // Corrupted VP8X WebP without image bitstream rejected
        byte[] fakeVp8x = buildFakeVp8xWithoutPayload();
        mvc.perform(multipart("/api/messages/stickers")
                        .file(new MockMultipartFile("file", "corrupt.webp", "image/webp", fakeVp8x))
                        .with(asUser(alice)))
                .andExpect(jsonPath("$.code").value(500));

        // Valid VP8L WebP accepted
        byte[] validWebp = buildMinimalVp8lWebp(16, 16);
        mvc.perform(multipart("/api/messages/stickers")
                        .file(new MockMultipartFile("file", "clean.webp", "image/webp", validWebp))
                        .with(asUser(alice)))
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.contentType").value("image/webp"));
    }

    @Test
    void idorChecks_forwardFullContent_boardPlanOwnership_andPrefsIsolation() throws Exception {
        makeMutual(alice, bob);
        makeMutual(alice, carol);
        String longText = "滑板长文本验证_" + "OLLIE练招要点".repeat(25);
        String acResp = mvc.perform(post("/api/messages/conversations/" + convAC + "/send").with(asUser(alice))
                        .contentType(MediaType.APPLICATION_JSON).content(objectMapper.writeValueAsString(Map.of("content", longText))))
                .andExpect(jsonPath("$.code").value(200))
                .andReturn().getResponse().getContentAsString();
        long acMsgId = objectMapper.readTree(acResp).path("data").path("message").path("messageId").asLong();

        // Cross-conversation forward IDOR rejected
        String forwardReq = objectMapper.writeValueAsString(Map.of(
                "messageType", "forward",
                "sourceConversationId", convAC,
                "forwardMessageIds", List.of(acMsgId)
        ));
        mvc.perform(post("/api/messages/conversations/" + convAB + "/send").with(asUser(bob))
                        .contentType(MediaType.APPLICATION_JSON).content(forwardReq))
                .andExpect(jsonPath("$.code").value(500));

        // Owner forward preserves full content (>120 chars) alongside preview
        mvc.perform(post("/api/messages/conversations/" + convAB + "/send").with(asUser(alice))
                        .contentType(MediaType.APPLICATION_JSON).content(forwardReq))
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.message.payload.items[0].content").value(longText));

        // Cross-user board_plan ownership check
        BoardPlanSnapshot bobPlan = new BoardPlanSnapshot();
        bobPlan.setKey("plan-bob-only");
        bobPlan.setOwnerId(bob.getUserId());
        bobPlan.setName("Bob Street Deck");
        bobPlan.setContentJson("{\"totalCents\":89900,\"demand\":{\"purpose\":\"street\"}}");
        boardPlanSnapshotRepository.save(bobPlan);

        mvc.perform(post("/api/messages/conversations/" + convAB + "/send").with(asUser(alice))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"messageType\":\"card\",\"payload\":{\"cardType\":\"board_plan\",\"refId\":\"plan-bob-only\"}}"))
                .andExpect(jsonPath("$.code").value(500));
        mvc.perform(post("/api/messages/conversations/" + convAB + "/send").with(asUser(bob))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"messageType\":\"card\",\"payload\":{\"cardType\":\"board_plan\",\"refId\":\"plan-bob-only\"}}"))
                .andExpect(jsonPath("$.code").value(200));

        // Prefs isolation & hidden auto-resurface
        mvc.perform(patch("/api/messages/conversations/" + convAB + "/pref").with(asUser(alice))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"pinned\":true,\"muted\":true,\"remarkName\":\"滨江板友\"}"))
                .andExpect(jsonPath("$.code").value(200));
        mvc.perform(get("/api/messages/conversations?keyword=滨江板友&tab=pinned").with(asUser(alice)))
                .andExpect(jsonPath("$.data.total").value(1));
        mvc.perform(get("/api/messages/conversations?tab=pinned").with(asUser(bob)))
                .andExpect(jsonPath("$.data.total").value(0));

        mvc.perform(patch("/api/messages/conversations/" + convAB + "/pref").with(asUser(alice))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"hidden\":true}"))
                .andExpect(jsonPath("$.code").value(200));
        mvc.perform(get("/api/messages/conversations").with(asUser(alice)))
                .andExpect(jsonPath("$.data.total").value(1));

        mvc.perform(post("/api/messages/conversations/" + convAB + "/send").with(asUser(bob))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"content\":\"wake up\"}"))
                .andExpect(jsonPath("$.code").value(200));
        mvc.perform(get("/api/messages/conversations").with(asUser(alice)))
                .andExpect(jsonPath("$.data.total").value(2));
    }

    @Test
    void search_star_quickReplies_sparkDetail_andSseCap() throws Exception {
        makeMutual(alice, bob);
        // Seed 3-day mutual streak for Spark detail test
        LocalDate today = PrivateMessageTime.now().toLocalDate();
        for (int ago = 2; ago >= 0; ago--) {
            PrivateMessage m1 = new PrivateMessage();
            m1.setConversationId(convAB);
            m1.setSenderId(alice.getUserId());
            m1.setReceiverId(bob.getUserId());
            m1.setContent("day " + ago + " a");
            m1.setCreateTime(today.minusDays(ago).atTime(10, 0));
            messageRepository.save(m1);
            PrivateMessage m2 = new PrivateMessage();
            m2.setConversationId(convAB);
            m2.setSenderId(bob.getUserId());
            m2.setReceiverId(alice.getUserId());
            m2.setContent("day " + ago + " b");
            m2.setCreateTime(today.minusDays(ago).atTime(11, 0));
            messageRepository.save(m2);
        }

        // Spark Detail endpoint returns rich tier, 7-day strip, milestone progress & ignite prompts
        mvc.perform(get("/api/messages/conversations/" + convAB + "/spark/detail").with(asUser(alice)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.days").value(3))
                .andExpect(jsonPath("$.data.todayState").value("BOTH"))
                .andExpect(jsonPath("$.data.tier").value("OLLIE_SPARK"))
                .andExpect(jsonPath("$.data.tierName").value("起跳小火"))
                .andExpect(jsonPath("$.data.nextMilestoneDays").value(7))
                .andExpect(jsonPath("$.data.longestStreak").value(3))
                .andExpect(jsonPath("$.data.last7Days.length()").value(7))
                .andExpect(jsonPath("$.data.quickIgnitePrompts.length()").value(3));

        // DB-paged search & context jump
        String r1 = mvc.perform(post("/api/messages/conversations/" + convAB + "/send").with(asUser(alice))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"content\":\"今晚练 Kickflip https://skatehub.local/place/1\"}"))
                .andExpect(jsonPath("$.code").value(200))
                .andReturn().getResponse().getContentAsString();
        long msgId = objectMapper.readTree(r1).path("data").path("message").path("messageId").asLong();

        mvc.perform(get("/api/messages/conversations/" + convAB + "/search?type=link&keyword=Kickflip").with(asUser(bob)))
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.total").value(1));

        mvc.perform(get("/api/messages/conversations/" + convAB + "/messages/" + msgId + "/context").with(asUser(bob)))
                .andExpect(jsonPath("$.code").value(200));

        // Star & Quick replies cap 10
        mvc.perform(post("/api/messages/conversations/" + convAB + "/messages/" + msgId + "/star").with(asUser(bob)))
                .andExpect(jsonPath("$.code").value(200));
        mvc.perform(get("/api/messages/stars").with(asUser(bob)))
                .andExpect(jsonPath("$.data.length()").value(1));

        for (int i = 1; i <= 10; i++) {
            mvc.perform(post("/api/messages/quick-replies").with(asUser(alice))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"shortcut\":\"常用" + i + "\",\"content\":\"内容" + i + "\"}"))
                    .andExpect(jsonPath("$.code").value(200));
        }
        mvc.perform(post("/api/messages/quick-replies").with(asUser(alice))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"shortcut\":\"第11条\",\"content\":\"超限\"}"))
                .andExpect(jsonPath("$.code").value(500));

        // Direct /api/user/reports with PRIVATE_MESSAGE rejected
        mvc.perform(post("/api/user/reports").with(asUser(carol))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"targetType\":\"PRIVATE_MESSAGE\",\"targetId\":" + msgId + ",\"reason\":\"广告\"}"))
                .andExpect(jsonPath("$.code").value(400));

        // SSE connection cap = 3
        long sseKey = 999999L;
        sseService.subscribe(sseKey);
        sseService.subscribe(sseKey);
        sseService.subscribe(sseKey);
        sseService.subscribe(sseKey);
        assertThat(sseService.activeConnectionCount(sseKey)).isEqualTo(3);
    }

    @Test
    void sparkDetail_fullHistoryAnd364ProgressBoundary() throws Exception {
        makeMutual(alice, bob);
        LocalDate today = PrivateMessageTime.now().toLocalDate();
        List<PrivateMessage> batch = new ArrayList<>();
        for (int ago = 0; ago < 364; ago++) {
            for (long sender : new long[]{alice.getUserId(), bob.getUserId()}) {
                PrivateMessage m = new PrivateMessage();
                m.setConversationId(convAB);
                m.setSenderId(sender);
                m.setReceiverId(sender == alice.getUserId() ? bob.getUserId() : alice.getUserId());
                m.setContent("d-" + ago);
                m.setCreateTime(today.minusDays(ago).atTime(12, 0));
                batch.add(m);
            }
        }
        messageRepository.saveAllAndFlush(batch);

        // At 364 consecutive days: daysToNextMilestone == 1, progressPercent MUST be < 100 (99)
        mvc.perform(get("/api/messages/conversations/" + convAB + "/spark/detail").with(asUser(alice)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.days").value(364))
                .andExpect(jsonPath("$.data.nextMilestoneDays").value(365))
                .andExpect(jsonPath("$.data.daysToNextMilestone").value(1))
                .andExpect(jsonPath("$.data.progressPercent").value(99))
                .andExpect(jsonPath("$.data.longestStreak").value(364))
                .andExpect(jsonPath("$.data.totalActiveDays").value(364));

        // Add days 364..367 (total 368 consecutive mutual days):
        // legacy /spark keeps days=366, capped=true; /spark/detail reports full-history longestStreak=368, totalActiveDays=368!
        List<PrivateMessage> more = new ArrayList<>();
        for (int ago = 364; ago < 368; ago++) {
            for (long sender : new long[]{alice.getUserId(), bob.getUserId()}) {
                PrivateMessage m = new PrivateMessage();
                m.setConversationId(convAB);
                m.setSenderId(sender);
                m.setReceiverId(sender == alice.getUserId() ? bob.getUserId() : alice.getUserId());
                m.setContent("d-" + ago);
                m.setCreateTime(today.minusDays(ago).atTime(12, 0));
                more.add(m);
            }
        }
        messageRepository.saveAllAndFlush(more);

        mvc.perform(get("/api/messages/conversations/" + convAB + "/spark").with(asUser(alice)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.days").value(366))
                .andExpect(jsonPath("$.data.capped").value(true));

        mvc.perform(get("/api/messages/conversations/" + convAB + "/spark/detail").with(asUser(alice)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.days").value(366))
                .andExpect(jsonPath("$.data.capped").value(true))
                .andExpect(jsonPath("$.data.progressPercent").value(100))
                .andExpect(jsonPath("$.data.daysToNextMilestone").value(0))
                .andExpect(jsonPath("$.data.longestStreak").value(368))
                .andExpect(jsonPath("$.data.totalActiveDays").value(368));
    }

    @Test
    void nudgeRollbackReleasesCooldownWithoutClearingOtherRequests() throws Exception {
        makeMutual(alice, bob);
        CurrentUser aliceActor = new CurrentUser(alice.getUserId(), "USER", alice.getUsername());
        // Rollback a nudge transaction
        transactionTemplate.executeWithoutResult(status -> {
            upgradeService.nudge(aliceActor, convAB);
            status.setRollbackOnly();
        });
        // Immediate retry in same direction MUST succeed after rollback
        PrivateMessageSendResponse ok = upgradeService.nudge(aliceActor, convAB);
        assertThat(ok.getMessage().getMessageType()).isEqualTo("nudge");
        // Committed nudge MUST enforce 30s cooldown on immediate second attempt
        assertThatThrownBy(() -> upgradeService.nudge(aliceActor, convAB))
                .isInstanceOf(BizException.class)
                .hasMessageContaining("后再拍");
    }

    @Test
    void forwardSingleAndMergedPreserveAttachmentsWithStrictTargetAuth() throws Exception {
        makeMutual(alice, bob);
        String convBCJson = mvc.perform(post("/api/messages/conversations").with(asUser(bob))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"targetUserId\":" + carol.getUserId() + "}"))
                .andReturn().getResponse().getContentAsString();
        Long convBC = objectMapper.readTree(convBCJson).path("data").path("conversationId").asLong();

        // Alice sends a valid PDF to Bob in convAB
        byte[] pdfBytes = "%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n".getBytes(StandardCharsets.ISO_8859_1);
        MockMultipartFile pdf = new MockMultipartFile("file", "sample.pdf", "application/pdf", pdfBytes);
        String sentResp = mvc.perform(multipart("/api/messages/conversations/" + convAB + "/send").file(pdf).with(asUser(alice)))
                .andExpect(jsonPath("$.code").value(200))
                .andReturn().getResponse().getContentAsString();
        long srcMsgId = objectMapper.readTree(sentResp).path("data").path("message").path("messageId").asLong();

        String limited = objectMapper.writeValueAsString(Map.of("messageType", "forward",
                "sourceConversationId", convAB, "forwardMessageIds", List.of(srcMsgId)));
        mvc.perform(post("/api/messages/conversations/" + convBC + "/send").with(asUser(bob))
                        .contentType(MediaType.APPLICATION_JSON).content(limited))
                .andExpect(jsonPath("$.code").value(500));
        makeMutual(bob, carol);

        // Single-item forward (forward_item) from convAB -> convBC by Bob
        String singleReq = objectMapper.writeValueAsString(Map.of(
                "messageType", "forward_item",
                "sourceConversationId", convAB,
                "forwardMessageIds", List.of(srcMsgId)
        ));
        String fwdSingleResp = mvc.perform(post("/api/messages/conversations/" + convBC + "/send").with(asUser(bob))
                        .contentType(MediaType.APPLICATION_JSON).content(singleReq))
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.message.messageType").value("file"))
                .andExpect(jsonPath("$.data.message.attachment.fileName").value("sample.pdf"))
                .andReturn().getResponse().getContentAsString();
        long fwdSingleId = objectMapper.readTree(fwdSingleResp).path("data").path("message").path("messageId").asLong();

        // Carol (target participant) CAN download forwarded file in convBC, CANNOT access source convAB!
        mvc.perform(get("/api/messages/conversations/" + convBC + "/messages/" + fwdSingleId + "/attachment").with(asUser(carol)))
                .andExpect(status().isOk())
                .andExpect(content().bytes(pdfBytes));
        mvc.perform(get("/api/messages/conversations/" + convAB + "/messages/" + srcMsgId + "/attachment").with(asUser(carol)))
                .andExpect(status().isNotFound());
        // Outsider (Alice is NOT in convBC) CANNOT access convBC attachment
        mvc.perform(get("/api/messages/conversations/" + convBC + "/messages/" + fwdSingleId + "/attachment").with(asUser(alice)))
                .andExpect(status().isNotFound());

        // Merged forward from convAB -> convBC by Bob
        String mergeReq = objectMapper.writeValueAsString(Map.of(
                "messageType", "forward",
                "sourceConversationId", convAB,
                "forwardMessageIds", List.of(srcMsgId)
        ));
        String mergeResp = mvc.perform(post("/api/messages/conversations/" + convBC + "/send").with(asUser(bob))
                        .contentType(MediaType.APPLICATION_JSON).content(mergeReq))
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.message.payload.items[0].hasAttachment").value(true))
                .andExpect(jsonPath("$.data.message.payload.items[0].attachmentName").value("sample.pdf"))
                .andReturn().getResponse().getContentAsString();
        // Never leak _storageKey or sourceConversationId to client JSON
        assertThat(mergeResp).doesNotContain("_storageKey");
        assertThat(mergeResp).doesNotContain("sourceConversationId");
        long fwdMergeId = objectMapper.readTree(mergeResp).path("data").path("message").path("messageId").asLong();

        mvc.perform(post("/api/messages/conversations/" + convBC + "/messages/" + fwdMergeId + "/star").with(asUser(carol)))
                .andExpect(jsonPath("$.code").value(200));
        String stars = mvc.perform(get("/api/messages/stars").with(asUser(carol)))
                .andExpect(jsonPath("$.code").value(200)).andReturn().getResponse().getContentAsString();
        assertThat(stars).contains("sample.pdf").doesNotContain("_storageKey");

        // Carol downloads forwarded item attachment from merged card; Alice (outsider to convBC) gets 404
        mvc.perform(get("/api/messages/conversations/" + convBC + "/messages/" + fwdMergeId + "/forward-items/0/attachment").with(asUser(carol)))
                .andExpect(status().isOk())
                .andExpect(content().bytes(pdfBytes));
        mvc.perform(get("/api/messages/conversations/" + convBC + "/messages/" + fwdMergeId + "/forward-items/0/attachment").with(asUser(alice)))
                .andExpect(status().isNotFound());
    }

    @Test
    void personalStickerStorageReuseAndDeleteKeepsHistoryReadable() throws Exception {
        makeMutual(alice, bob);
        byte[] gif = buildSimpleGif(8, 8, 2);
        MockMultipartFile file = new MockMultipartFile("file", "reuse.gif", "image/gif", gif);
        String up = mvc.perform(multipart("/api/messages/stickers").file(file).with(asUser(alice)))
                .andExpect(jsonPath("$.code").value(200))
                .andReturn().getResponse().getContentAsString();
        long stickerId = objectMapper.readTree(up).path("data").path("stickerId").asLong();
        Path pmDir = tempDir.resolve("pm-upgrade-store");
        long filesAfterUpload;
        try (var s = java.nio.file.Files.list(pmDir)) { filesAfterUpload = s.count(); }

        // Sending the same personal sticker twice reuses storageKey with ZERO duplicate files
        String sendBody = "{\"messageType\":\"sticker\",\"payload\":{\"source\":\"personal\",\"stickerId\":" + stickerId + "}}";
        String m1Resp = mvc.perform(post("/api/messages/conversations/" + convAB + "/send").with(asUser(alice))
                        .contentType(MediaType.APPLICATION_JSON).content(sendBody))
                .andExpect(jsonPath("$.code").value(200))
                .andReturn().getResponse().getContentAsString();
        String m2Resp = mvc.perform(post("/api/messages/conversations/" + convAB + "/send").with(asUser(alice))
                        .contentType(MediaType.APPLICATION_JSON).content(sendBody))
                .andExpect(jsonPath("$.code").value(200))
                .andReturn().getResponse().getContentAsString();
        long filesAfterSend;
        try (var s = java.nio.file.Files.list(pmDir)) { filesAfterSend = s.count(); }
        assertThat(filesAfterSend).isEqualTo(filesAfterUpload);

        long msg1 = objectMapper.readTree(m1Resp).path("data").path("message").path("messageId").asLong();
        long msg2 = objectMapper.readTree(m2Resp).path("data").path("message").path("messageId").asLong();

        // Deleting sticker from favorites removes it from /stickers, while old sent messages remain 100% readable
        mvc.perform(delete("/api/messages/stickers/" + stickerId).with(asUser(alice)))
                .andExpect(jsonPath("$.code").value(200));
        mvc.perform(get("/api/messages/stickers/" + stickerId + "/image").with(asUser(alice)))
                .andExpect(status().isNotFound());
        mvc.perform(get("/api/messages/conversations/" + convAB + "/messages/" + msg1 + "/attachment").with(asUser(bob)))
                .andExpect(status().isOk())
                .andExpect(content().bytes(gif));
        mvc.perform(get("/api/messages/conversations/" + convAB + "/messages/" + msg2 + "/attachment").with(asUser(alice)))
                .andExpect(status().isOk())
                .andExpect(content().bytes(gif));
    }

    @Test
    void strangerDefaultLimitedBlocksStickerBeforeReplyAndAllowsAfterReply() throws Exception {
        // No setting row for bob -> default LIMITED blocks stranger stickers before reply
        assertThat(settingRepository.findById(bob.getUserId())).isEmpty();
        String stickerBody = "{\"messageType\":\"sticker\",\"payload\":{\"source\":\"builtin\",\"pack\":\"skate-life\",\"key\":\"ollie-fire\",\"label\":\"火热起跳\"}}";
        mvc.perform(post("/api/messages/conversations/" + convAB + "/send").with(asUser(alice))
                        .contentType(MediaType.APPLICATION_JSON).content(stickerBody))
                .andExpect(jsonPath("$.code").value(500));

        // Bob replies once -> lifts stranger media/sticker limit
        mvc.perform(post("/api/messages/conversations/" + convAB + "/send").with(asUser(bob))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"content\":\"hi\"}"))
                .andExpect(jsonPath("$.code").value(200));
        mvc.perform(post("/api/messages/conversations/" + convAB + "/send").with(asUser(alice))
                        .contentType(MediaType.APPLICATION_JSON).content(stickerBody))
                .andExpect(jsonPath("$.code").value(200));
    }

    @Test
    void adminCannotShareBoardPlanCardInPrivateMessage() throws Exception {
        Admin admin = new Admin();
        admin.setAccount("pm_admin_plan");
        admin.setPassword("hashed");
        admin.setRole("1");
        admin = adminRepository.saveAndFlush(admin);

        PrivateConversation ac = new PrivateConversation();
        ac.setUserAId(-admin.getAdminId());
        ac.setUserBId(alice.getUserId());
        ac = conversationRepository.saveAndFlush(ac);

        var adminAuth = authentication(new UsernamePasswordAuthenticationToken(
                new CurrentUser(admin.getAdminId(), "ADMIN", admin.getAccount()),
                null,
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN"))));

        mvc.perform(post("/api/messages/conversations/" + ac.getConversationId() + "/send").with(adminAuth)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"messageType\":\"card\",\"payload\":{\"cardType\":\"board_plan\",\"refId\":\"any-plan\"}}"))
                .andExpect(jsonPath("$.code").value(500))
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("管理员私信暂不支持")));
    }

    @Test
    void sseBoundedDispatchDoesNotBlockCallerOnSlowClient() throws Exception {
        long slowKey = 888777L;
        var emittersField = PrivateMessageSseService.class.getDeclaredField("emitters");
        emittersField.setAccessible(true);
        @SuppressWarnings("unchecked")
        var map = (java.util.concurrent.ConcurrentHashMap<Long, java.util.Deque<org.springframework.web.servlet.mvc.method.annotation.SseEmitter>>) emittersField.get(sseService);
        var queue = new java.util.concurrent.ConcurrentLinkedDeque<org.springframework.web.servlet.mvc.method.annotation.SseEmitter>();
        queue.add(new org.springframework.web.servlet.mvc.method.annotation.SseEmitter() {
            @Override
            public void send(SseEventBuilder builder) {
                try { Thread.sleep(1500); } catch (InterruptedException ignored) { Thread.currentThread().interrupt(); }
            }
        });
        map.put(slowKey, queue);
        try {
            long start = System.nanoTime();
            transactionTemplate.executeWithoutResult(status ->
                    sseService.publishAfterCommit(slowKey, "message.created", Map.of("test", true)));
            long elapsedMs = (System.nanoTime() - start) / 1_000_000L;
            // Bounded wait (200ms) prevents slow emitter (1500ms) from stalling HTTP thread for 2s
            assertThat(elapsedMs).isLessThan(900L);
            assertThat(PrivateMessageSseService.MAX_DISPATCH_THREADS).isEqualTo(16);
        } finally {
            map.remove(slowKey);
        }
    }

    private static byte[] buildSimpleGif(int width, int height, int frames) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.writeBytes("GIF89a".getBytes(StandardCharsets.US_ASCII));
        out.write(width & 0xFF);
        out.write((width >> 8) & 0xFF);
        out.write(height & 0xFF);
        out.write((height >> 8) & 0xFF);
        out.write(0x80);
        out.write(0x00);
        out.write(0x00);
        out.writeBytes(new byte[]{0, 0, 0, (byte) 255, (byte) 255, (byte) 255});
        for (int i = 0; i < frames; i++) {
            out.write(0x2C);
            out.writeBytes(new byte[]{0, 0, 0, 0, 1, 0, 1, 0, 0});
            out.write(0x02);
            out.write(0x02);
            out.write(0x4C);
            out.write(0x01);
            out.write(0x00);
        }
        out.write(0x3B);
        return out.toByteArray();
    }

    private static byte[] buildFakeVp8xWithoutPayload() {
        ByteBuffer buf = ByteBuffer.allocate(30).order(ByteOrder.LITTLE_ENDIAN);
        buf.put("RIFF".getBytes(StandardCharsets.US_ASCII));
        buf.putInt(22);
        buf.put("WEBP".getBytes(StandardCharsets.US_ASCII));
        buf.put("VP8X".getBytes(StandardCharsets.US_ASCII));
        buf.putInt(10);
        buf.putInt(0);
        buf.put((byte) 15).put((byte) 0).put((byte) 0);
        buf.put((byte) 15).put((byte) 0).put((byte) 0);
        return buf.array();
    }

    private static byte[] buildMinimalVp8lWebp(int width, int height) {
        ByteBuffer buf = ByteBuffer.allocate(30).order(ByteOrder.LITTLE_ENDIAN);
        buf.put("RIFF".getBytes(StandardCharsets.US_ASCII));
        buf.putInt(22);
        buf.put("WEBP".getBytes(StandardCharsets.US_ASCII));
        buf.put("VP8L".getBytes(StandardCharsets.US_ASCII));
        buf.putInt(10);
        buf.put((byte) 0x2F);
        int bits = ((width - 1) & 0x3FFF) | (((height - 1) & 0x3FFF) << 14);
        buf.putInt(bits);
        buf.put(new byte[5]);
        return buf.array();
    }
}
