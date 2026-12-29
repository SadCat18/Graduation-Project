package com.skatehub.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.skatehub.board.entity.BoardPlanSnapshot;
import com.skatehub.board.repository.BoardPlanSnapshotRepository;
import com.skatehub.dao.*;
import com.skatehub.pojo.*;
import com.skatehub.pojo.message.*;
import com.skatehub.pojo.message.PrivateMessageUpgradeDtos.*;
import com.skatehub.pojo.skate.TrainingPlan;
import com.skatehub.util.BizException;
import com.skatehub.util.CurrentUser;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Function;
import java.util.stream.Collectors;

import static com.skatehub.service.PrivateMessageService.participantKey;

@Service
@RequiredArgsConstructor
public class PrivateMessageUpgradeService {

    public static final Set<String> ALLOWED_REACTIONS = Set.of("🛹", "🔥", "💯", "👍", "😂", "🙏", "❤️", "👀");
    private static final Set<String> CARD_TYPES = Set.of("board_plan", "activity", "place", "post", "training_plan", "meetup");
    private static final Set<String> MEETUP_ACTIONS = Set.of("ACCEPTED", "RESCHEDULE", "DECLINED");
    private static final long NUDGE_COOLDOWN_MS = 30_000L;
    private static final int MAX_QUICK_REPLIES = 10;
    private static final int MAX_FORWARD_ITEMS = 20;

    private record NudgeSlot(long timestampMs, long seq) {}

    private final AtomicLong nudgeSeq = new AtomicLong(1);
    private final ConcurrentHashMap<String, NudgeSlot> nudgeCooldowns = new ConcurrentHashMap<>();

    private final PrivateMessageService pmService;
    private final PrivateAttachmentStorage storage;
    private final PrivateConversationRepository conversationRepository;
    private final PrivateMessageRepository messageRepository;
    private final PrivateConversationPrefRepository prefRepository;
    private final PrivateMessageReactionRepository reactionRepository;
    private final PrivateMessageStarRepository starRepository;
    private final PrivateQuickReplyRepository quickReplyRepository;
    private final PrivateStickerService stickerService;
    private final PrivateSafetyService safetyService;
    private final PrivateMessageSseService sseService;
    private final UserRepository userRepository;
    private final UserFollowRepository followRepository;
    private final ActivityRepository activityRepository;
    private final ActivitySignRepository activitySignRepository;
    private final PlaceRepository placeRepository;
    private final PostRepository postRepository;
    private final TrainingPlanRepository trainingPlanRepository;
    private final BoardPlanSnapshotRepository boardPlanSnapshotRepository;
    private final UserGrowthService userGrowthService;
    private final ObjectMapper objectMapper;

    // -------------------------------------------------------------------------
    // Rich Send: text | sticker | card | forward
    // -------------------------------------------------------------------------

    @Transactional
    public PrivateMessageSendResponse sendRich(CurrentUser currentUser, Long conversationId, MessageSendRequest request) {
        String type = request == null || request.getMessageType() == null || request.getMessageType().isBlank()
                ? "text" : request.getMessageType().trim().toLowerCase(Locale.ROOT);
        if ("text".equals(type)) {
            return pmService.sendMessage(currentUser, conversationId, request);
        }
        if ("forward_item".equals(type)) {
            return forwardSingleItem(currentUser, conversationId, request);
        }
        Long currentKey = participantKey(currentUser);
        PrivateConversation conversation = pmService.requireParticipantForUpdate(conversationId, currentKey);
        Long targetKey = pmService.otherUserId(conversation, currentKey);
        safetyService.assertCanSend(conversation, currentKey, targetKey, "sticker".equals(type));

        PrivateMessage original = pmService.requireOriginal(conversationId, request.getReplyToMessageId());
        PrivateMessage message = new PrivateMessage();
        message.setMessageType(type);

        switch (type) {
            case "sticker" -> prepareStickerMessage(currentUser, request, message);
            case "card" -> prepareCardMessage(currentUser, currentKey, request, message);
            case "forward" -> prepareForwardMessage(currentKey, conversation, targetKey, request, message);
            default -> throw new BizException("不支持的消息类型");
        }
        return pmService.persistAndPublish(conversation, currentKey, message, original);
    }

    private PrivateMessageSendResponse forwardSingleItem(CurrentUser currentUser, Long targetConversationId, MessageSendRequest req) {
        Long currentKey = participantKey(currentUser);
        Long sourceConvId = req.getSourceConversationId();
        List<Long> ids = req.getForwardMessageIds();
        if (sourceConvId == null || sourceConvId <= 0 || ids == null || ids.size() != 1 || ids.get(0) == null) {
            throw new BizException("请选择单条要转发的消息");
        }
        // Strict IDOR check: caller MUST participate in source conversation
        PrivateConversation sourceConv = pmService.requireParticipant(sourceConvId, currentKey);
        PrivateMessage src = messageRepository.findByConversationIdAndMessageId(sourceConv.getConversationId(), ids.get(0))
                .filter(m -> "NORMAL".equals(m.getStatus()))
                .orElseThrow(() -> new BizException("选中的消息不可转发"));

        PrivateConversation targetConv = pmService.requireParticipantForUpdate(targetConversationId, currentKey);
        Long targetKey = pmService.otherUserId(targetConv, currentKey);
        String srcType = Objects.requireNonNullElse(src.getMessageType(), "text");
        safetyService.assertCanSend(targetConv, currentKey, targetKey, carriesMedia(src));

        PrivateMessage out = new PrivateMessage();
        switch (srcType) {
            case "image", "file", "video", "voice" -> {
                var resource = storage.open(src);
                if (resource == null) throw new BizException("原附件不可用，无法转发");
                String ext = fileExtFromNameOrType(src.getAttachmentName(), src.getAttachmentType());
                String copiedKey = storage.save(resource, src.getAttachmentSize(), src.getAttachmentType(), ext);
                out.setMessageType(srcType);
                out.setContent(src.getContent());
                out.setAttachmentKey(copiedKey);
                out.setAttachmentName(src.getAttachmentName());
                out.setAttachmentType(src.getAttachmentType());
                out.setAttachmentSize(src.getAttachmentSize());
                if (src.getThumbnailKey() != null && src.getThumbnailSize() != null) {
                    var thumb = storage.open(src.getThumbnailKey(), "image/jpeg", src.getThumbnailSize());
                    if (thumb != null) {
                        out.setThumbnailKey(storage.save(thumb, src.getThumbnailSize(), "image/jpeg", "jpg"));
                        out.setThumbnailSize(src.getThumbnailSize());
                    }
                }
            }
            case "sticker" -> {
                out.setMessageType("sticker");
                out.setContent(src.getContent());
                out.setPayloadJson(src.getPayloadJson());
                if (src.getAttachmentKey() != null) {
                    var resource = storage.open(src);
                    if (resource == null) throw new BizException("原表情不可用，无法转发");
                    String ext = fileExtFromNameOrType(src.getAttachmentName(), src.getAttachmentType());
                    out.setAttachmentKey(storage.save(resource, src.getAttachmentSize(), src.getAttachmentType(), ext));
                    out.setAttachmentName(src.getAttachmentName());
                    out.setAttachmentType(src.getAttachmentType());
                    out.setAttachmentSize(src.getAttachmentSize());
                }
            }
            case "card" -> {
                out.setMessageType("card");
                out.setContent(src.getContent());
                out.setPayloadJson(src.getPayloadJson());
            }
            case "forward" -> {
                out.setMessageType("forward");
                out.setContent(src.getContent());
                out.setPayloadJson(cloneForwardPayload(src.getPayloadJson()));
            }
            default -> {
                out.setMessageType("text");
                String text = src.getContent() == null ? "" : src.getContent().trim();
                if (text.isEmpty()) throw new BizException("选中的消息不可转发");
                out.setContent(trimLimit(text, 1000));
            }
        }
        return pmService.persistAndPublish(targetConv, currentKey, out, null);
    }

    private String cloneForwardPayload(String rawJson) {
        if (rawJson == null || rawJson.isBlank()) return rawJson;
        Map<String, Object> parsed = parsePayload(rawJson);
        if (parsed.get("items") instanceof List<?> rawItems) {
            List<Map<String, Object>> cloned = new ArrayList<>();
            for (Object obj : rawItems) {
                if (!(obj instanceof Map<?, ?> m)) continue;
                Map<String, Object> item = new LinkedHashMap<>();
                m.forEach((k, v) -> item.put(String.valueOf(k), v));
                if (item.get("_storageKey") instanceof String key
                        && item.get("attachmentType") instanceof String type
                        && item.get("attachmentSize") instanceof Number sizeNum) {
                    var res = storage.open(key, type, sizeNum.longValue());
                    if (res != null) {
                        String ext = fileExtFromNameOrType(str(item.get("attachmentName")), type);
                        item.put("_storageKey", storage.save(res, sizeNum.longValue(), type, ext));
                    } else {
                        item.remove("_storageKey");
                        item.put("hasAttachment", false);
                    }
                }
                cloned.add(item);
            }
            parsed.put("items", cloned);
        }
        return toJson(parsed);
    }

    private static String fileExtFromNameOrType(String name, String type) {
        if (name != null && name.contains(".")) {
            String ext = name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
            if (!ext.isBlank() && ext.length() <= 8) return ext;
        }
        if (type == null) return "bin";
        return switch (type) {
            case "image/png" -> "png";
            case "image/gif" -> "gif";
            case "image/webp" -> "webp";
            case "image/jpeg" -> "jpg";
            case "application/pdf" -> "pdf";
            case "text/plain" -> "txt";
            case "application/zip" -> "zip";
            case "video/mp4" -> "mp4";
            case "video/quicktime" -> "mov";
            case "video/webm" -> "webm";
            case "audio/wav" -> "wav";
            default -> "bin";
        };
    }

    private void prepareStickerMessage(CurrentUser user, MessageSendRequest req, PrivateMessage msg) {
        Map<String, Object> in = req.getPayload();
        if (in == null) throw new BizException("缺少表情参数");
        String source = str(in.get("source"));
        Map<String, Object> out = new LinkedHashMap<>();
        if ("builtin".equals(source)) {
            String pack = str(in.get("pack"));
            String key = str(in.get("key"));
            String label = str(in.get("label"));
            if (!pack.matches("[a-z0-9_-]{1,32}") || !key.matches("[a-z0-9_-]{1,64}")) {
                throw new BizException("内置表情参数无效");
            }
            out.put("source", "builtin");
            out.put("pack", pack);
            out.put("key", key);
            out.put("label", label.isEmpty() ? key : trimLimit(label, 32));
            msg.setContent("[表情] " + out.get("label"));
        } else if ("personal".equals(source)) {
            Number sidNum = in.get("stickerId") instanceof Number n ? n : null;
            if (sidNum == null || sidNum.longValue() <= 0) throw new BizException("个人表情编号无效");
            var copied = stickerService.copyForMessage(user, sidNum.longValue());
            out.put("source", "personal");
            out.put("stickerId", copied.stickerId());
            out.put("contentType", copied.contentType());
            if (copied.label() != null) out.put("label", copied.label());
            // Copy local bytes without HTTP re-upload so deleting the sticker never breaks history.
            msg.setAttachmentKey(copied.storageKey());
            msg.setAttachmentName("sticker" + extOf(copied.contentType()));
            msg.setAttachmentType(copied.contentType());
            msg.setAttachmentSize(copied.byteSize());
            msg.setContent("[表情]" + (copied.label() != null ? " " + copied.label() : ""));
        } else {
            throw new BizException("表情来源无效");
        }
        msg.setPayloadJson(toJson(out));
    }

    private void prepareCardMessage(CurrentUser user, Long currentKey, MessageSendRequest req, PrivateMessage msg) {
        Map<String, Object> in = req.getPayload();
        if (in == null) throw new BizException("缺少卡片参数");
        String cardType = str(in.get("cardType")).toLowerCase(Locale.ROOT);
        if (!CARD_TYPES.contains(cardType)) throw new BizException("不支持的卡片类型");

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("cardType", cardType);
        Map<String, Object> snapshot = new LinkedHashMap<>();
        String previewText;

        switch (cardType) {
            case "meetup" -> {
                String title = trimLimit(str(in.get("title")), 60);
                String timeText = trimLimit(str(in.get("time")), 40);
                String placeName = trimLimit(str(in.get("placeName")), 80);
                Long placeId = toPositiveLong(in.get("placeId"));
                if (title.isEmpty() || timeText.isEmpty() || placeName.isEmpty()) {
                    throw new BizException("请填写约滑主题、时间和场地");
                }
                if (placeId != null) {
                    Place p = placeRepository.findById(placeId).orElse(null);
                    if (p != null) {
                        snapshot.put("placeId", p.getPlaceId());
                        placeName = p.getName();
                        if (p.getAddress() != null) snapshot.put("address", p.getAddress());
                    }
                }
                snapshot.put("title", title);
                snapshot.put("time", timeText);
                snapshot.put("placeName", placeName);
                snapshot.put("note", trimLimit(str(in.get("note")), 120));
                out.put("status", "PENDING");
                out.put("snapshot", snapshot);
                previewText = "[约滑邀请] " + title + " · " + placeName;
            }
            case "board_plan" -> {
                String planKey = str(in.get("refId"));
                if (planKey.isEmpty()) throw new BizException("缺少选板方案编号");
                if (currentKey < 0) throw new BizException("管理员私信暂不支持发送选板配置单，请使用普通会员账号保存并分享");
                BoardPlanSnapshot plan = boardPlanSnapshotRepository.findByKeyAndOwnerId(planKey, currentKey)
                        .orElseThrow(() -> new BizException("无权分享该选板方案或方案不存在"));
                out.put("refId", plan.getKey());
                snapshot.put("name", plan.getName());
                snapshot.put("note", plan.getNote());
                try {
                    var node = objectMapper.readTree(plan.getContentJson());
                    if (!node.path("totalCents").isMissingNode() && !node.path("totalCents").isNull()) {
                        snapshot.put("totalCents", node.path("totalCents").asLong());
                    }
                    snapshot.put("purpose", node.path("demand").path("purpose").asText(""));
                    snapshot.put("budgetCents", node.path("demand").path("budgetCents").isNumber()
                            ? node.path("demand").path("budgetCents").asLong() : null);
                    snapshot.put("selection", objectMapper.convertValue(node.path("selection"), Object.class));
                    snapshot.put("demand", objectMapper.convertValue(node.path("demand"), Object.class));
                } catch (Exception ignored) {}
                out.put("snapshot", snapshot);
                previewText = "[选板配置单] " + plan.getName();
            }
            case "activity" -> {
                Long id = toPositiveLong(in.get("refId"));
                if (id == null) throw new BizException("活动编号无效");
                Activity act = activityRepository.findById(id).orElseThrow(() -> new BizException("活动不存在"));
                if (!"1".equals(act.getReviewStatus())) throw new BizException("该活动暂不可分享");
                out.put("refId", act.getActivityId());
                snapshot.put("title", act.getTitle());
                snapshot.put("place", act.getPlace());
                snapshot.put("city", act.getCity());
                snapshot.put("activityTime", act.getActivityTime() == null ? "" : act.getActivityTime().toString());
                snapshot.put("maxNum", act.getMaxNum());
                snapshot.put("signNum", act.getSignNum());
                out.put("snapshot", snapshot);
                previewText = "[约板活动] " + act.getTitle();
            }
            case "place" -> {
                Long id = toPositiveLong(in.get("refId"));
                if (id == null) throw new BizException("场地编号无效");
                Place place = placeRepository.findById(id).orElseThrow(() -> new BizException("场地不存在"));
                out.put("refId", place.getPlaceId());
                snapshot.put("name", place.getName());
                snapshot.put("address", place.getAddress());
                snapshot.put("score", place.getScore());
                out.put("snapshot", snapshot);
                previewText = "[滑板场地] " + place.getName();
            }
            case "post" -> {
                Long id = toPositiveLong(in.get("refId"));
                if (id == null) throw new BizException("帖子编号无效");
                Post post = postRepository.findById(id).orElseThrow(() -> new BizException("帖子不存在"));
                out.put("refId", post.getPostId());
                snapshot.put("title", post.getTitle());
                snapshot.put("category", post.getCategory());
                snapshot.put("excerpt", trimLimit(Objects.requireNonNullElse(post.getContent(), ""), 80));
                out.put("snapshot", snapshot);
                previewText = "[社区帖子] " + post.getTitle();
            }
            case "training_plan" -> {
                Long id = toPositiveLong(in.get("refId"));
                if (id == null) throw new BizException("训练计划编号无效");
                TrainingPlan plan = trainingPlanRepository.findById(id).orElseThrow(() -> new BizException("训练计划不存在"));
                out.put("refId", plan.getPlanId());
                snapshot.put("planName", plan.getPlanName());
                snapshot.put("durationDays", plan.getDurationDays());
                snapshot.put("difficultyLevel", plan.getDifficultyLevel());
                out.put("snapshot", snapshot);
                previewText = "[训练计划] " + plan.getPlanName();
            }
            default -> throw new BizException("不支持的卡片类型");
        }
        msg.setContent(previewText);
        msg.setPayloadJson(toJson(out));
    }

    private static final Set<String> MEDIA_TYPES = Set.of("image", "file", "video", "voice", "sticker");

    private boolean carriesMedia(PrivateMessage message) {
        String type = Objects.requireNonNullElse(message.getMessageType(), "text");
        return message.getAttachmentKey() != null || MEDIA_TYPES.contains(type)
                || ("forward".equals(type) && containsMedia(parsePayload(message.getPayloadJson())));
    }

    private static boolean containsMedia(Object node) {
        if (node instanceof List<?> items) return items.stream().anyMatch(PrivateMessageUpgradeService::containsMedia);
        if (!(node instanceof Map<?, ?> item)) return false;
        return item.containsKey("_storageKey") || Boolean.TRUE.equals(item.get("hasAttachment"))
                || MEDIA_TYPES.contains(Objects.toString(item.get("type"), ""))
                || containsMedia(item.get("items")) || containsMedia(item.get("payload"));
    }

    private void prepareForwardMessage(Long currentKey, PrivateConversation target, Long targetKey,
                                       MessageSendRequest req, PrivateMessage msg) {
        Long sourceConvId = req.getSourceConversationId();
        List<Long> ids = req.getForwardMessageIds();
        if (sourceConvId == null || sourceConvId <= 0 || ids == null || ids.isEmpty()) {
            throw new BizException("请选择要转发的消息");
        }
        if (ids.size() > MAX_FORWARD_ITEMS) {
            throw new BizException("单次最多合并转发 " + MAX_FORWARD_ITEMS + " 条消息");
        }
        // Strict IDOR protection: caller MUST be a participant of the source conversation!
        PrivateConversation sourceConv = pmService.requireParticipant(sourceConvId, currentKey);
        List<Long> uniqueIds = ids.stream().filter(Objects::nonNull).distinct().toList();
        List<PrivateMessage> found = messageRepository.visibleReplies(sourceConv.getConversationId(), uniqueIds);
        if (found.isEmpty()) throw new BizException("选中的消息不可转发");
        if (found.stream().anyMatch(this::carriesMedia)) {
            safetyService.assertCanSend(target, currentKey, targetKey, true);
        }
        found.sort(Comparator.comparing(PrivateMessage::getMessageId));

        Set<Long> senderUids = found.stream().map(PrivateMessage::getSenderId).filter(k -> k > 0).collect(Collectors.toSet());
        Map<Long, String> names = senderUids.isEmpty() ? Map.of()
                : userRepository.findAllById(senderUids).stream().collect(Collectors.toMap(User::getUserId, User::getUsername));

        Long otherKey = pmService.otherUserId(sourceConv, currentKey);
        String otherName = otherKey < 0 ? "管理员"
                : userRepository.findById(otherKey).map(User::getUsername).orElse("滑友");
        String title = "与" + otherName + "的聊天记录";

        List<Map<String, Object>> items = new ArrayList<>();
        int itemIdx = 0;
        for (PrivateMessage m : found) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("itemIndex", itemIdx);
            row.put("senderName", m.getSenderId() < 0 ? "管理员" : names.getOrDefault(m.getSenderId(), "滑友"));
            row.put("type", m.getMessageType());
            String fullContent = Objects.requireNonNullElse(m.getContent(), "");
            String preview = "file".equals(m.getMessageType()) && m.getAttachmentName() != null
                    ? "[文件] " + m.getAttachmentName()
                    : trimLimit(fullContent, 120);
            row.put("content", trimLimit(fullContent, 1000));
            row.put("preview", preview);
            if (m.getAttachmentKey() != null && m.getAttachmentType() != null && m.getAttachmentSize() != null) {
                var resource = storage.open(m);
                if (resource != null) {
                    String ext = fileExtFromNameOrType(m.getAttachmentName(), m.getAttachmentType());
                    String copiedKey = storage.save(resource, m.getAttachmentSize(), m.getAttachmentType(), ext);
                    // _storageKey is stripped by PrivateMessageService.sanitizePayload and never exposed to clients
                    row.put("_storageKey", copiedKey);
                    row.put("hasAttachment", true);
                }
            }
            if (m.getAttachmentName() != null) {
                row.put("attachmentName", m.getAttachmentName());
                row.put("attachmentType", m.getAttachmentType());
                row.put("attachmentSize", m.getAttachmentSize());
            }
            if (m.getPayloadJson() != null && !m.getPayloadJson().isBlank()) {
                row.put("payload", parsePayload(m.getPayloadJson()));
            }
            row.put("createTime", m.getCreateTime() == null ? "" : m.getCreateTime().toString());
            items.add(row);
            itemIdx++;
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("title", title);
        out.put("count", items.size());
        out.put("items", items);
        msg.setContent("[聊天记录] " + title + "（" + items.size() + "条）");
        msg.setPayloadJson(toJson(out));
    }

    // -------------------------------------------------------------------------
    // Nudge (拍一拍, 30s cooldown)
    // -------------------------------------------------------------------------

    @Transactional
    public PrivateMessageSendResponse nudge(CurrentUser currentUser, Long conversationId) {
        Long currentKey = participantKey(currentUser);
        PrivateConversation conversation = pmService.requireParticipantForUpdate(conversationId, currentKey);
        Long targetKey = pmService.otherUserId(conversation, currentKey);
        safetyService.assertCanSend(conversation, currentKey, targetKey, false);

        String cdKey = conversationId + ":" + currentKey;
        long now = System.currentTimeMillis();
        NudgeSlot mySlot = new NudgeSlot(now, nudgeSeq.getAndIncrement());
        long[] waitMs = new long[]{-1L};
        nudgeCooldowns.compute(cdKey, (k, existing) -> {
            if (existing != null && now - existing.timestampMs() < NUDGE_COOLDOWN_MS) {
                waitMs[0] = NUDGE_COOLDOWN_MS - (now - existing.timestampMs());
                return existing;
            }
            return mySlot;
        });
        if (waitMs[0] >= 0) {
            long waitSec = Math.max(1, (waitMs[0] + 999) / 1000);
            throw new BizException("刚拍过对方啦，请 " + waitSec + " 秒后再拍");
        }
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCompletion(int status) {
                    if (status != STATUS_COMMITTED) {
                        // Compare-and-remove exact slot identity so rollback never clears another request's cooldown
                        nudgeCooldowns.remove(cdKey, mySlot);
                    }
                }
            });
        }

        try {
            String actorName = displayName(currentKey);
            String targetName = displayName(targetKey);
            String suffix = safetyService.getOrDefaultSetting(targetKey).getNudgeSuffix();
            if (suffix == null || suffix.isBlank()) suffix = "的滑板";

            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("actorName", actorName);
            payload.put("targetName", targetName);
            payload.put("suffix", suffix);

            PrivateMessage msg = new PrivateMessage();
            msg.setMessageType("nudge");
            msg.setContent(actorName + " 拍了拍 " + targetName + suffix);
            msg.setPayloadJson(toJson(payload));
            PrivateMessageSendResponse resp = pmService.persistAndPublish(conversation, currentKey, msg, null);
            sseService.publishAfterCommit(targetKey, "nudge.created", Map.of(
                    "conversationId", conversationId, "message", resp.getMessage()));
            return resp;
        } catch (RuntimeException ex) {
            nudgeCooldowns.remove(cdKey, mySlot);
            throw ex;
        }
    }

    // -------------------------------------------------------------------------
    // Reactions (toggle / switch)
    // -------------------------------------------------------------------------

    @Transactional
    public List<ReactionSummary> toggleReaction(CurrentUser currentUser, Long conversationId, Long messageId, String emoji) {
        Long currentKey = participantKey(currentUser);
        PrivateConversation conversation = pmService.requireParticipant(conversationId, currentKey);
        if (emoji == null || !ALLOWED_REACTIONS.contains(emoji.trim())) {
            throw new BizException("不支持的表态表情");
        }
        String cleanEmoji = emoji.trim();
        messageRepository.findByConversationIdAndMessageId(conversationId, messageId)
                .filter(m -> "NORMAL".equals(m.getStatus()))
                .orElseThrow(() -> new BizException("消息不存在"));

        var existing = reactionRepository.findByMessageIdAndUserKey(messageId, currentKey);
        if (existing.isPresent()) {
            if (cleanEmoji.equals(existing.get().getEmoji())) {
                reactionRepository.delete(existing.get());
            } else {
                existing.get().setEmoji(cleanEmoji);
                reactionRepository.save(existing.get());
            }
        } else {
            PrivateMessageReaction r = new PrivateMessageReaction();
            r.setConversationId(conversationId);
            r.setMessageId(messageId);
            r.setUserKey(currentKey);
            r.setEmoji(cleanEmoji);
            reactionRepository.save(r);
        }
        List<PrivateMessageReaction> all = reactionRepository.findByMessageId(messageId);
        List<ReactionSummary> summaryForMe = summarizeReactions(all, currentKey);
        Long targetKey = pmService.otherUserId(conversation, currentKey);
        sseService.publishAfterCommit(targetKey, "message.reaction", Map.of(
                "conversationId", conversationId,
                "messageId", messageId,
                "reactions", summarizeReactions(all, targetKey)
        ));
        return summaryForMe;
    }

    public static List<ReactionSummary> summarizeReactions(List<PrivateMessageReaction> rows, Long viewerKey) {
        if (rows == null || rows.isEmpty()) return List.of();
        Map<String, Integer> counts = new LinkedHashMap<>();
        Set<String> mineSet = new HashSet<>();
        for (PrivateMessageReaction r : rows) {
            counts.merge(r.getEmoji(), 1, Integer::sum);
            if (viewerKey.equals(r.getUserKey())) mineSet.add(r.getEmoji());
        }
        return counts.entrySet().stream()
                .map(e -> new ReactionSummary(e.getKey(), e.getValue(), mineSet.contains(e.getKey())))
                .toList();
    }

    // -------------------------------------------------------------------------
    // Card Action (Meetup card: invitee responds ACCEPTED / RESCHEDULE / DECLINED)
    // -------------------------------------------------------------------------

    @Transactional
    public PrivateMessageView cardAction(CurrentUser currentUser, Long conversationId, Long messageId, String action) {
        Long currentKey = participantKey(currentUser);
        PrivateConversation conversation = pmService.requireParticipant(conversationId, currentKey);
        String act = action == null ? "" : action.trim().toUpperCase(Locale.ROOT);
        if (!MEETUP_ACTIONS.contains(act)) throw new BizException("不支持的约滑响应状态");

        PrivateMessage msg = messageRepository.findByConversationIdAndMessageId(conversationId, messageId)
                .filter(m -> "NORMAL".equals(m.getStatus()) && "card".equals(m.getMessageType()))
                .orElseThrow(() -> new BizException("互动卡片不存在"));
        if (currentKey.equals(msg.getSenderId())) {
            throw new BizException("仅受邀方可响应约滑邀请");
        }
        Map<String, Object> payload = parsePayload(msg.getPayloadJson());
        if (!"meetup".equals(payload.get("cardType"))) {
            throw new BizException("该卡片不支持此操作");
        }
        if (act.equals(payload.get("status"))) {
            return pmService.toMessageView(msg, currentKey, null);
        }
        payload.put("status", act);
        payload.put("respondedAt", PrivateMessageTime.now().toString());
        msg.setPayloadJson(toJson(payload));
        PrivateMessage saved = messageRepository.save(msg);

        PrivateMessageView viewForActor = pmService.toMessageView(saved, currentKey, null);
        Long otherKey = pmService.otherUserId(conversation, currentKey);
        PrivateMessageView viewForSender = pmService.toMessageView(saved, otherKey, null);
        sseService.publishAfterCommit(otherKey, "card.updated", Map.of(
                "conversationId", conversationId, "message", viewForSender));
        return viewForActor;
    }

    // -------------------------------------------------------------------------
    // Conversation Preferences, Tabs, Read-All, Contacts, Profile Card
    // -------------------------------------------------------------------------

    public PrivateConversationPageResponse listConversationsEnhanced(CurrentUser currentUser, int page, int size,
                                                                     String keyword, boolean unreadOnly, String tab) {
        Long currentKey = participantKey(currentUser);
        int currentPage = Math.max(1, page);
        int currentSize = Math.min(Math.max(1, size), 50);
        String kw = keyword == null ? "" : keyword.trim().toLowerCase(Locale.ROOT);
        String tabKey = tab == null || tab.isBlank() ? "all" : tab.trim().toLowerCase(Locale.ROOT);

        List<PrivateConversation> all = conversationRepository.findByUserIdOrderByLastMessageTimeDesc(currentKey);
        if (all.isEmpty()) {
            return PrivateConversationPageResponse.builder()
                    .page(currentPage).size(currentSize).total(0).totalPages(0).list(List.of()).build();
        }
        List<Long> cids = all.stream().map(PrivateConversation::getConversationId).toList();
        Map<Long, PrivateConversationPref> prefs = prefRepository.findByOwnerKeyAndConversationIdIn(currentKey, cids)
                .stream().collect(Collectors.toMap(PrivateConversationPref::getConversationId, Function.identity()));

        // Filter out hidden conversations unless a newer message arrived after hiddenBeforeMessageId
        List<PrivateConversation> visible = all.stream().filter(c -> {
            PrivateConversationPref pref = prefs.get(c.getConversationId());
            if (pref == null || pref.getHiddenBeforeMessageId() <= 0) return true;
            long lastId = c.getLastMessageId() == null ? 0L : c.getLastMessageId();
            return lastId > pref.getHiddenBeforeMessageId();
        }).toList();

        List<PrivateConversationView> views = pmService.buildConversationViewsWithPrefs(currentKey, visible, prefs);

        // Apply keyword (matches username, remarkName, groupTag, lastMessageContent — safe substring, no LIKE wildcard injection)
        if (!kw.isEmpty()) {
            views = views.stream().filter(v ->
                    containsIgnoreCase(v.getOtherUsername(), kw)
                            || containsIgnoreCase(v.getRemarkName(), kw)
                            || containsIgnoreCase(v.getGroupTag(), kw)
                            || containsIgnoreCase(v.getLastMessageContent(), kw)
            ).toList();
        }
        if (unreadOnly || "unread".equals(tabKey)) {
            views = views.stream().filter(v -> v.getUnreadCount() > 0 || Boolean.TRUE.equals(v.getManualUnread())).toList();
        } else if ("pinned".equals(tabKey)) {
            views = views.stream().filter(v -> Boolean.TRUE.equals(v.getPinned())).toList();
        } else if ("admin".equals(tabKey)) {
            views = views.stream().filter(v -> "ADMIN".equals(v.getOtherRole())).toList();
        } else if ("stranger".equals(tabKey)) {
            views = views.stream().filter(v -> !"ADMIN".equals(v.getOtherRole()) && !Boolean.TRUE.equals(v.getMutualFollow())).toList();
        }

        // Sort: pinned_at DESC first, then lastMessageTime DESC
        List<PrivateConversationView> sorted = new ArrayList<>(views);
        sorted.sort((a, b) -> {
            PrivateConversationPref pa = prefs.get(a.getConversationId());
            PrivateConversationPref pb = prefs.get(b.getConversationId());
            LocalDateTime pinA = pa == null ? null : pa.getPinnedAt();
            LocalDateTime pinB = pb == null ? null : pb.getPinnedAt();
            if (pinA != null && pinB != null) return pinB.compareTo(pinA);
            if (pinA != null) return -1;
            if (pinB != null) return 1;
            LocalDateTime ta = a.getLastMessageTime();
            LocalDateTime tb = b.getLastMessageTime();
            if (ta == null && tb == null) return 0;
            if (ta == null) return 1;
            if (tb == null) return -1;
            return tb.compareTo(ta);
        });

        int total = sorted.size();
        int totalPages = total == 0 ? 0 : (int) Math.ceil((double) total / currentSize);
        int from = Math.min((currentPage - 1) * currentSize, total);
        int to = Math.min(from + currentSize, total);
        return PrivateConversationPageResponse.builder()
                .page(currentPage).size(currentSize).total(total).totalPages(totalPages)
                .list(sorted.subList(from, to)).build();
    }

    @Transactional
    public PrivateConversationPref updatePref(CurrentUser currentUser, Long conversationId, ConversationPrefRequest req) {
        Long currentKey = participantKey(currentUser);
        PrivateConversation conv = pmService.requireParticipant(conversationId, currentKey);
        PrivateConversationPref pref = prefRepository.findByConversationIdAndOwnerKey(conversationId, currentKey)
                .orElseGet(() -> {
                    PrivateConversationPref p = new PrivateConversationPref();
                    p.setConversationId(conversationId);
                    p.setOwnerKey(currentKey);
                    return p;
                });
        if (req.pinned() != null) {
            pref.setPinnedAt(req.pinned() ? PrivateMessageTime.now() : null);
        }
        if (req.muted() != null) pref.setMuted(req.muted());
        if (req.manualUnread() != null) pref.setManualUnread(req.manualUnread());
        if (Boolean.TRUE.equals(req.hidden())) {
            pref.setHiddenBeforeMessageId(conv.getLastMessageId() == null ? 0L : conv.getLastMessageId());
            pref.setPinnedAt(null);
            pref.setManualUnread(false);
        } else if (Boolean.FALSE.equals(req.hidden())) {
            pref.setHiddenBeforeMessageId(0L);
        }
        if (req.remarkName() != null) {
            String r = req.remarkName().trim();
            if (r.length() > 40) throw new BizException("备注名最多 40 个字符");
            pref.setRemarkName(r.isEmpty() ? null : r);
        }
        if (req.groupTag() != null) {
            String g = req.groupTag().trim();
            if (g.length() > 24) throw new BizException("分组标签最多 24 个字符");
            pref.setGroupTag(g.isEmpty() ? null : g);
        }
        return prefRepository.save(pref);
    }

    @Transactional
    public void markAllRead(CurrentUser currentUser) {
        Long currentKey = participantKey(currentUser);
        messageRepository.markAllMessagesRead(currentKey);
        List<PrivateConversationPref> prefs = prefRepository.findByOwnerKey(currentKey);
        for (PrivateConversationPref p : prefs) {
            if (p.isManualUnread()) {
                p.setManualUnread(false);
                prefRepository.save(p);
            }
        }
    }

    public List<ContactItem> contacts(CurrentUser currentUser, String keyword) {
        Long currentKey = participantKey(currentUser);
        if (currentKey < 0) return List.of();
        String kw = keyword == null ? "" : keyword.trim().toLowerCase(Locale.ROOT);
        List<UserFollow> following = followRepository.findByFollowerIdAndStatusOrderByCreateTimeDesc(currentKey, "1");
        if (following.isEmpty()) return List.of();
        List<Long> ids = following.stream().map(UserFollow::getFolloweeId).distinct().toList();
        Set<Long> followerSet = followRepository.findByFolloweeIdAndStatusOrderByCreateTimeDesc(currentKey, "1")
                .stream().map(UserFollow::getFollowerId).collect(Collectors.toSet());
        Map<Long, User> users = userRepository.findAllById(ids).stream()
                .collect(Collectors.toMap(User::getUserId, Function.identity()));
        List<ContactItem> result = new ArrayList<>();
        for (Long id : ids) {
            User u = users.get(id);
            if (u == null || !"0".equals(u.getStatus()) || u.getManagedAdminId() != null) continue;
            if (!kw.isEmpty() && !containsIgnoreCase(u.getUsername(), kw) && !containsIgnoreCase(u.getSkateStyle(), kw)) continue;
            result.add(new ContactItem(u.getUserId(), u.getUsername(), u.getAvatar(), u.getSkateStyle(), followerSet.contains(id)));
        }
        result.sort(Comparator.comparing(ContactItem::mutual).reversed());
        return result;
    }

    public ProfileCardView profileCard(CurrentUser currentUser, Long conversationId) {
        Long currentKey = participantKey(currentUser);
        PrivateConversation conv = pmService.requireParticipant(conversationId, currentKey);
        Long otherKey = pmService.otherUserId(conv, currentKey);
        PrivateConversationPref pref = prefRepository.findByConversationIdAndOwnerKey(conversationId, currentKey).orElse(null);
        if (otherKey < 0) {
            return new ProfileCardView(Math.abs(otherKey), "ADMIN", "管理员", null, null,
                    "SkateHub 官方管理与支持通道", null, false, false, false,
                    pref == null ? null : pref.getRemarkName(), pref == null ? null : pref.getGroupTag(),
                    List.of(), List.of());
        }
        User other = userRepository.findById(otherKey).orElse(null);
        Integer level = null;
        if (other != null) {
            userGrowthService.fillGrowthInfo(other);
            level = other.getLevel();
        }
        boolean following = currentKey > 0 && followRepository.existsByFollowerIdAndFolloweeIdAndStatus(currentKey, otherKey, "1");
        boolean mutual = following && followRepository.existsByFollowerIdAndFolloweeIdAndStatus(otherKey, currentKey, "1");
        boolean blocked = safetyService.isBlockedByMe(currentKey, otherKey);

        List<Map<String, Object>> sharedActivities = new ArrayList<>();
        if (currentKey > 0) {
            Set<Long> myActs = activitySignRepository.findByUserIdOrderBySignTimeDesc(currentKey)
                    .stream().map(ActivitySign::getActivityId).collect(Collectors.toSet());
            List<Long> common = activitySignRepository.findByUserIdOrderBySignTimeDesc(otherKey)
                    .stream().map(ActivitySign::getActivityId).filter(myActs::contains).distinct().limit(5).toList();
            if (!common.isEmpty()) {
                for (Activity a : activityRepository.findAllById(common)) {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("activityId", a.getActivityId());
                    m.put("title", a.getTitle());
                    m.put("place", a.getPlace());
                    sharedActivities.add(m);
                }
            }
        }
        List<Map<String, Object>> places = placeRepository.findByVerificationStatusOrderByCreateTimeDesc("APPROVED")
                .stream().limit(3).map(p -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("placeId", p.getPlaceId());
                    m.put("name", p.getName());
                    m.put("address", p.getAddress());
                    return m;
                }).toList();

        return new ProfileCardView(
                otherKey, "USER",
                other == null ? "已注销用户" : other.getUsername(),
                other == null ? null : other.getAvatar(),
                other == null ? null : other.getSkateStyle(),
                other == null ? null : other.getBio(),
                level, mutual, following, blocked,
                pref == null ? null : pref.getRemarkName(),
                pref == null ? null : pref.getGroupTag(),
                sharedActivities, places
        );
    }

    // -------------------------------------------------------------------------
    // Extended Search & 15+15 Context Jump
    // -------------------------------------------------------------------------

    public MessageSearchPage searchMessages(CurrentUser currentUser, Long conversationId,
                                            String keyword, String type, String sender,
                                            String dateFrom, String dateTo, int page, int size) {
        Long currentKey = participantKey(currentUser);
        pmService.requireParticipant(conversationId, currentKey);
        int currentPage = Math.max(1, page);
        int currentSize = Math.min(Math.max(1, size), 50);
        String kw = keyword == null ? "" : keyword.trim().toLowerCase(Locale.ROOT);
        String tp = type == null || type.isBlank() ? "all" : type.trim().toLowerCase(Locale.ROOT);
        String sd = sender == null || sender.isBlank() ? "all" : sender.trim().toLowerCase(Locale.ROOT);
        LocalDate fromDate = dateFrom == null || dateFrom.isBlank() ? null : LocalDate.parse(dateFrom.trim());
        LocalDate toDate = dateTo == null || dateTo.isBlank() ? null : LocalDate.parse(dateTo.trim());

        PrivateConversationPref pref = prefRepository.findByConversationIdAndOwnerKey(conversationId, currentKey).orElse(null);
        long minId = pref == null ? 0L : pref.getHiddenBeforeMessageId();
        LocalDateTime fromTime = fromDate == null ? null : fromDate.atStartOfDay();
        LocalDateTime toTime = toDate == null ? null : toDate.plusDays(1).atStartOfDay();

        var resultPage = messageRepository.searchMessagesPaged(
                conversationId, minId, currentKey, sd, tp, kw, fromTime, toTime,
                PageRequest.of(currentPage - 1, currentSize));
        List<PrivateMessageView> views = pmService.toMessageViewsEnriched(conversationId, resultPage.getContent(), currentKey);
        return new MessageSearchPage(currentPage, currentSize, resultPage.getTotalElements(), views);
    }

    public List<PrivateMessageView> messageContext(CurrentUser currentUser, Long conversationId, Long messageId) {
        Long currentKey = participantKey(currentUser);
        pmService.requireParticipant(conversationId, currentKey);
        PrivateMessage anchor = messageRepository.findByConversationIdAndMessageId(conversationId, messageId)
                .filter(m -> "NORMAL".equals(m.getStatus()))
                .orElseThrow(() -> new BizException("这条消息已不可用"));
        PageRequest limit15 = PageRequest.of(0, 15);
        List<PrivateMessage> before = new ArrayList<>(messageRepository.visiblePage(conversationId, messageId, limit15).getContent());
        Collections.reverse(before);
        List<PrivateMessage> after = messageRepository.visibleAfter(conversationId, messageId, limit15);
        List<PrivateMessage> combined = new ArrayList<>(before.size() + 1 + after.size());
        combined.addAll(before);
        combined.add(anchor);
        combined.addAll(after);
        return pmService.toMessageViewsEnriched(conversationId, combined, currentKey);
    }

    // -------------------------------------------------------------------------
    // Stars (收藏夹) & Quick Replies (常用语) & Typing & Report
    // -------------------------------------------------------------------------

    @Transactional
    public void starMessage(CurrentUser currentUser, Long conversationId, Long messageId) {
        Long key = participantKey(currentUser);
        pmService.requireParticipant(conversationId, key);
        messageRepository.findByConversationIdAndMessageId(conversationId, messageId)
                .filter(m -> "NORMAL".equals(m.getStatus()))
                .orElseThrow(() -> new BizException("消息不存在"));
        if (starRepository.findByOwnerKeyAndMessageId(key, messageId).isEmpty()) {
            PrivateMessageStar s = new PrivateMessageStar();
            s.setOwnerKey(key);
            s.setConversationId(conversationId);
            s.setMessageId(messageId);
            starRepository.save(s);
        }
    }

    @Transactional
    public void unstarMessage(CurrentUser currentUser, Long conversationId, Long messageId) {
        Long key = participantKey(currentUser);
        pmService.requireParticipant(conversationId, key);
        starRepository.deleteByOwnerKeyAndMessageId(key, messageId);
    }

    public List<StarredMessageItem> listStars(CurrentUser currentUser) {
        Long key = participantKey(currentUser);
        List<PrivateMessageStar> stars = starRepository.findByOwnerKeyOrderByCreateTimeDesc(key);
        if (stars.isEmpty()) return List.of();
        List<Long> mids = stars.stream().map(PrivateMessageStar::getMessageId).distinct().toList();
        Map<Long, PrivateMessage> msgs = messageRepository.findAllById(mids).stream()
                .filter(m -> "NORMAL".equals(m.getStatus()))
                .collect(Collectors.toMap(PrivateMessage::getMessageId, Function.identity()));
        Set<Long> senderUids = msgs.values().stream().map(PrivateMessage::getSenderId).filter(k -> k > 0).collect(Collectors.toSet());
        Map<Long, String> names = senderUids.isEmpty() ? Map.of()
                : userRepository.findAllById(senderUids).stream().collect(Collectors.toMap(User::getUserId, User::getUsername));
        List<StarredMessageItem> out = new ArrayList<>();
        for (PrivateMessageStar s : stars) {
            PrivateMessage m = msgs.get(s.getMessageId());
            if (m == null) continue;
            String senderName = m.getSenderId() < 0 ? "管理员" : names.getOrDefault(m.getSenderId(), "滑友");
            out.add(new StarredMessageItem(s.getStarId(), s.getConversationId(), s.getMessageId(),
                    m.getMessageType(), m.getContent(), safePayload(m.getPayloadJson()),
                    senderName, m.getCreateTime(), s.getCreateTime()));
        }
        return out;
    }

    public List<QuickReplyView> listQuickReplies(CurrentUser currentUser) {
        return quickReplyRepository.findByOwnerKeyOrderBySortOrderAscReplyIdAsc(participantKey(currentUser))
                .stream().map(r -> new QuickReplyView(r.getReplyId(), r.getShortcut(), r.getContent(), r.getSortOrder())).toList();
    }

    @Transactional
    public QuickReplyView addQuickReply(CurrentUser currentUser, QuickReplyRequest req) {
        Long key = participantKey(currentUser);
        if (quickReplyRepository.countByOwnerKey(key) >= MAX_QUICK_REPLIES) {
            throw new BizException("快捷常用语最多保存 " + MAX_QUICK_REPLIES + " 条");
        }
        String shortcut = req == null || req.shortcut() == null ? "" : req.shortcut().trim();
        String content = req == null || req.content() == null ? "" : req.content().trim();
        if (shortcut.isEmpty() || shortcut.length() > 24) throw new BizException("常用语标题需为 1 至 24 字符");
        if (content.isEmpty() || content.length() > 500) throw new BizException("常用语内容需为 1 至 500 字符");
        PrivateQuickReply r = new PrivateQuickReply();
        r.setOwnerKey(key);
        r.setShortcut(shortcut);
        r.setContent(content);
        r.setSortOrder((int) quickReplyRepository.countByOwnerKey(key));
        PrivateQuickReply saved = quickReplyRepository.save(r);
        return new QuickReplyView(saved.getReplyId(), saved.getShortcut(), saved.getContent(), saved.getSortOrder());
    }

    @Transactional
    public void removeQuickReply(CurrentUser currentUser, Long replyId) {
        Long key = participantKey(currentUser);
        PrivateQuickReply r = quickReplyRepository.findByOwnerKeyAndReplyId(key, replyId)
                .orElseThrow(() -> new BizException("常用语不存在"));
        quickReplyRepository.delete(r);
    }

    public void notifyTyping(CurrentUser currentUser, Long conversationId) {
        Long key = participantKey(currentUser);
        PrivateConversation conv = pmService.requireParticipant(conversationId, key);
        Long targetKey = pmService.otherUserId(conv, key);
        if (!safetyService.isBlockedEitherWay(key, targetKey)) {
            sseService.publishTyping(conversationId, key, targetKey);
        }
    }

    @Transactional
    public ReportRecord reportMessage(CurrentUser actor, CurrentUser reporterMember, Long conversationId, Long messageId, ReportMessageRequest req) {
        Long key = participantKey(actor);
        PrivateConversation conv = pmService.requireParticipant(conversationId, key);
        PrivateMessage msg = messageRepository.findByConversationIdAndMessageId(conversationId, messageId)
                .filter(m -> "NORMAL".equals(m.getStatus()))
                .orElseThrow(() -> new BizException("消息不存在"));
        return safetyService.reportMessage(reporterMember, conv, msg, req);
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    private boolean matchesType(PrivateMessage m, String type) {
        String mt = Objects.requireNonNullElse(m.getMessageType(), "text");
        return switch (type) {
            case "all" -> true;
            case "image" -> "image".equals(mt) || "video".equals(mt);
            case "file" -> "file".equals(mt);
            case "card" -> "card".equals(mt) || "forward".equals(mt);
            case "link" -> "text".equals(mt) && m.getContent() != null
                    && (m.getContent().contains("http://") || m.getContent().contains("https://"));
            default -> mt.equals(type);
        };
    }

    private String displayName(Long key) {
        if (key < 0) return "管理员";
        return userRepository.findById(key).map(User::getUsername).orElse("滑友");
    }

    private String toJson(Object value) {
        try {
            return objectMapper.writeValueAsString(value);
        } catch (Exception e) {
            throw new BizException("消息数据序列化失败");
        }
    }

    private Map<String, Object> safePayload(String json) {
        return (Map<String, Object>) PrivateMessageService.sanitizePayload(parsePayload(json));
    }

    @SuppressWarnings("unchecked")
    Map<String, Object> parsePayload(String json) {
        if (json == null || json.isBlank()) return new LinkedHashMap<>();
        try {
            return objectMapper.readValue(json, new TypeReference<LinkedHashMap<String, Object>>() {});
        } catch (Exception e) {
            return new LinkedHashMap<>();
        }
    }

    private static String str(Object v) {
        return v == null ? "" : String.valueOf(v).trim();
    }

    private static Long toPositiveLong(Object v) {
        if (v instanceof Number n && n.longValue() > 0) return n.longValue();
        if (v instanceof String s && s.trim().matches("[0-9]{1,18}")) {
            long val = Long.parseLong(s.trim());
            return val > 0 ? val : null;
        }
        return null;
    }

    private static String trimLimit(String s, int max) {
        return s.codePointCount(0, s.length()) > max ? s.substring(0, s.offsetByCodePoints(0, max)) : s;
    }

    private static boolean containsIgnoreCase(String haystack, String needleLower) {
        return haystack != null && haystack.toLowerCase(Locale.ROOT).contains(needleLower);
    }

    private static String extOf(String mime) {
        return switch (Objects.requireNonNullElse(mime, "")) {
            case "image/png" -> ".png";
            case "image/gif" -> ".gif";
            case "image/webp" -> ".webp";
            default -> ".jpg";
        };
    }
}
