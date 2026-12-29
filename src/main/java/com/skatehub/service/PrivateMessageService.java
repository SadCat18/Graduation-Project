package com.skatehub.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.skatehub.dao.*;
import com.skatehub.pojo.*;
import com.skatehub.pojo.message.*;
import com.skatehub.pojo.message.PrivateMessageUpgradeDtos.ReactionSummary;
import com.skatehub.pojo.message.PrivateMessageView.Reply;
import com.skatehub.util.BizException;
import com.skatehub.util.CurrentUser;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.FileSystemResource;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Slice;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class PrivateMessageService {

    private final PrivateConversationRepository conversationRepository;
    private final PrivateMessageRepository messageRepository;
    private final UserRepository userRepository;
    private final PrivateAttachmentStorage storage;

    private static final ObjectMapper PAYLOAD_MAPPER = new ObjectMapper();
    private PrivateSafetyService safetyService;
    private PrivateMessageSseService sseService;
    private PrivateConversationPrefRepository prefRepository;
    private PrivateMessageReactionRepository reactionRepository;
    private PrivateMessageStarRepository starRepository;

    @Autowired(required = false)
    void wireUpgradeDeps(PrivateSafetyService safetyService,
                         PrivateMessageSseService sseService,
                         PrivateConversationPrefRepository prefRepository,
                         PrivateMessageReactionRepository reactionRepository,
                         PrivateMessageStarRepository starRepository) {
        this.safetyService = safetyService;
        this.sseService = sseService;
        this.prefRepository = prefRepository;
        this.reactionRepository = reactionRepository;
        this.starRepository = starRepository;
    }

    @Transactional
    public PrivateConversation createOrGetConversation(CurrentUser currentUser, Long targetUserId) {
        Long currentKey = participantKey(currentUser);
        if (targetUserId == null || targetUserId <= 0) {
            throw new BizException("目标用户不存在");
        }
        if (currentKey.equals(targetUserId)) {
            throw new BizException("不能给自己发送私信");
        }
        User target = userRepository.findById(targetUserId).orElseThrow(() -> new BizException("目标用户不存在"));
        Long targetKey = target.getManagedAdminId() == null ? targetUserId : -target.getManagedAdminId();
        if (currentKey.equals(targetKey)) {
            throw new BizException("不能给自己发送私信");
        }
        if ("1".equals(target.getStatus())) throw new BizException("目标用户无法接收私信");
        Long userAId = Math.min(currentKey, targetKey);
        Long userBId = Math.max(currentKey, targetKey);
        return conversationRepository.findByUserAIdAndUserBId(userAId, userBId)
                .orElseGet(() -> {
                    PrivateConversation conversation = new PrivateConversation();
                    conversation.setUserAId(userAId);
                    conversation.setUserBId(userBId);
                    return conversationRepository.save(conversation);
                });
    }

    public PrivateConversationPageResponse listConversations(CurrentUser currentUser, int page, int size,
                                                             String keyword, boolean unreadOnly) {
        Long currentKey = participantKey(currentUser);
        int currentPage = Math.max(1, page);
        int currentSize = Math.min(Math.max(1, size), 50);
        String normalizedKeyword = keyword == null ? "" : keyword.trim();
        Page<PrivateConversation> conversationPage = conversationRepository.searchByUserId(
                currentKey,
                normalizedKeyword,
                unreadOnly,
                PageRequest.of(currentPage - 1, currentSize));
        List<PrivateConversation> conversations = conversationPage.getContent();
        List<PrivateConversationView> list = buildConversationViews(currentKey, conversations);
        return PrivateConversationPageResponse.builder()
                .page(currentPage)
                .size(currentSize)
                .total(conversationPage.getTotalElements())
                .totalPages(conversationPage.getTotalPages())
                .list(list)
                .build();
    }

    public List<PrivateConversationView> listConversations(CurrentUser currentUser) {
        Long currentKey = participantKey(currentUser);
        List<PrivateConversation> conversations = conversationRepository.findByUserIdOrderByLastMessageTimeDesc(currentKey);
        return buildConversationViews(currentKey, conversations);
    }

    private List<PrivateConversationView> buildConversationViews(Long currentKey, List<PrivateConversation> conversations) {
        Map<Long, PrivateConversationPref> prefs = Map.of();
        if (prefRepository != null && !conversations.isEmpty()) {
            List<Long> cids = conversations.stream().map(PrivateConversation::getConversationId).toList();
            prefs = prefRepository.findByOwnerKeyAndConversationIdIn(currentKey, cids).stream()
                    .collect(Collectors.toMap(PrivateConversationPref::getConversationId, Function.identity()));
        }
        return buildConversationViewsWithPrefs(currentKey, conversations, prefs);
    }

    List<PrivateConversationView> buildConversationViewsWithPrefs(Long currentKey,
                                                                  List<PrivateConversation> conversations,
                                                                  Map<Long, PrivateConversationPref> prefs) {
        List<Long> otherIds = conversations.stream()
                .map(item -> otherUserId(item, currentKey))
                .filter(key -> key > 0)
                .distinct()
                .toList();
        Map<Long, User> users = userRepository.findAllById(otherIds).stream()
                .collect(Collectors.toMap(User::getUserId, Function.identity()));
        List<Long> adminIds = conversations.stream()
                .map(item -> otherUserId(item, currentKey))
                .filter(key -> key < 0)
                .map(key -> -key)
                .distinct().toList();
        Map<Long, String> adminAvatars = adminIds.isEmpty() ? Map.of()
                : conversationRepository.findAdminAvatars(adminIds).stream()
                        .collect(Collectors.toMap(a -> -a.getAdminId(), PrivateConversationRepository.AdminAvatar::getAvatar));
        List<Long> conversationIds = conversations.stream()
                .map(PrivateConversation::getConversationId)
                .toList();
        Map<Long, Long> unreadCounts = conversationIds.isEmpty()
                ? Collections.emptyMap()
                : messageRepository.countUnreadByConversationIds(conversationIds, currentKey).stream()
                        .collect(Collectors.toMap(
                                PrivateMessageRepository.ConversationUnreadCount::getConversationId,
                                PrivateMessageRepository.ConversationUnreadCount::getUnreadCount
                        ));
        return conversations.stream()
                .map(item -> toConversationView(
                        item,
                        currentKey,
                        users.get(otherUserId(item, currentKey)),
                        adminAvatars.get(otherUserId(item, currentKey)),
                        unreadCounts.getOrDefault(item.getConversationId(), 0L),
                        prefs == null ? null : prefs.get(item.getConversationId())))
                .toList();
    }

    public PrivateMessagePageResponse listMessages(CurrentUser currentUser, Long conversationId, Long beforeMessageId, int size) {
        Long currentKey = participantKey(currentUser);
        PrivateConversation conversation = requireParticipant(conversationId, currentKey);
        int currentSize = Math.min(Math.max(1, size), 100);
        PageRequest pageRequest = PageRequest.of(0, currentSize);
        long hiddenBefore = 0L;
        if (prefRepository != null) {
            hiddenBefore = prefRepository.findByConversationIdAndOwnerKey(conversationId, currentKey)
                    .map(PrivateConversationPref::getHiddenBeforeMessageId).orElse(0L);
        }
        Slice<PrivateMessage> messageSlice = hiddenBefore > 0
                ? messageRepository.visiblePageAfter(conversation.getConversationId(), hiddenBefore, beforeMessageId, pageRequest)
                : messageRepository.visiblePage(conversation.getConversationId(), beforeMessageId, pageRequest);
        List<PrivateMessageView> ordered = new ArrayList<>(toMessageViewsEnriched(conversationId, messageSlice.getContent(), currentKey));
        Collections.reverse(ordered);
        Long nextBeforeMessageId = messageSlice.hasNext() && !ordered.isEmpty() ? ordered.get(0).getMessageId() : null;
        return PrivateMessagePageResponse.builder()
                .list(ordered)
                .nextBeforeMessageId(nextBeforeMessageId)
                .hasMore(messageSlice.hasNext())
                .build();
    }

    List<PrivateMessageView> toMessageViewsEnriched(Long conversationId, List<PrivateMessage> messages, Long currentKey) {
        if (messages.isEmpty()) return List.of();
        List<Long> replyIds = messages.stream().map(PrivateMessage::getReplyToMessageId)
                .filter(Objects::nonNull).distinct().toList();
        Map<Long, PrivateMessage> originals = replyIds.isEmpty() ? Map.of()
                : messageRepository.visibleReplies(conversationId, replyIds).stream()
                        .collect(Collectors.toMap(PrivateMessage::getMessageId, Function.identity()));
        List<Long> mids = messages.stream().map(PrivateMessage::getMessageId).toList();
        Map<Long, List<PrivateMessageReaction>> reactionsByMsg = reactionRepository == null ? Map.of()
                : reactionRepository.findByMessageIdIn(mids).stream()
                        .collect(Collectors.groupingBy(PrivateMessageReaction::getMessageId));
        Set<Long> starredIds = starRepository == null ? Set.of()
                : starRepository.findByOwnerKeyAndMessageIdIn(currentKey, mids).stream()
                        .map(PrivateMessageStar::getMessageId).collect(Collectors.toSet());
        return messages.stream().map(message -> {
            PrivateMessageView view = toMessageView(message, currentKey,
                    message.getReplyToMessageId() == null ? null : originals.get(message.getReplyToMessageId()));
            List<PrivateMessageReaction> rx = reactionsByMsg.get(message.getMessageId());
            if (rx != null && !rx.isEmpty()) {
                view.setReactions(PrivateMessageUpgradeService.summarizeReactions(rx, currentKey));
            }
            if (starredIds.contains(message.getMessageId())) {
                view.setStarred(true);
            }
            return view;
        }).toList();
    }

    public PrivateHistoryView.Results searchHistory(CurrentUser currentUser, Long conversationId,
                                                    PrivateHistoryView.SearchRequest request) {
        Long key = participantKey(currentUser);
        requireParticipant(conversationId, key);
        String keyword = request.keyword() == null ? "" : request.keyword().strip();
        String kind = request.kind() == null ? "all" : request.kind();
        if (!Set.of("all", "text", "media", "file", "voice").contains(kind)
                || keyword.length() > 80 || (request.beforeMessageId() != null && request.beforeMessageId() < 1)
                || (keyword.isEmpty() && Set.of("all", "text").contains(kind))) {
            throw new BizException("请输入关键词或选择媒体类型");
        }
        var page = messageRepository.searchHistory(conversationId, request.beforeMessageId(), keyword, kind, PageRequest.of(0, 20));
        List<PrivateHistoryView.Hit> list = page.stream().map(m -> historyHit(m, key)).toList();
        return new PrivateHistoryView.Results(list, page.hasNext() && !list.isEmpty() ? list.get(list.size()-1).messageId() : null);
    }

    public List<PrivateHistoryView.Hit> historyContext(CurrentUser currentUser, Long conversationId, Long messageId) {
        Long key = participantKey(currentUser);
        requireParticipant(conversationId, key);
        PrivateMessage anchor = messageRepository.findByConversationIdAndMessageId(conversationId, messageId)
                .filter(m -> "NORMAL".equals(m.getStatus())).orElseThrow(() -> new BizException("这条消息已不可用"));
        PageRequest size = PageRequest.of(0, 5);
        List<PrivateMessage> list = new ArrayList<>(messageRepository.visiblePage(conversationId, messageId, size).getContent());
        Collections.reverse(list);
        list.add(anchor);
        list.addAll(messageRepository.visibleAfter(conversationId, messageId, size));
        return list.stream().map(m -> historyHit(m, key)).toList();
    }

    public PrivateHistoryView.Spark spark(CurrentUser currentUser, Long conversationId) {
        Long key = participantKey(currentUser);
        PrivateConversation conversation = requireParticipant(conversationId, key);
        LocalDate today = PrivateMessageTime.now().toLocalDate();
        var rows = messageRepository.conversationDays(conversationId, key, otherUserId(conversation, key),
                today.minusDays(366).atStartOfDay(), today.plusDays(1).atStartOfDay());
        return countSpark(today, key, rows);
    }

    public PrivateMessageUpgradeDtos.SparkDetailView sparkDetail(CurrentUser currentUser, Long conversationId) {
        Long key = participantKey(currentUser);
        PrivateConversation conversation = requireParticipant(conversationId, key);
        var now = PrivateMessageTime.now();
        LocalDate today = now.toLocalDate();
        // Query full conversation history so longestStreak & totalActiveDays never truncate at 367 days,
        // while countSpark() preserves the legacy 366-day capped contract for /spark parity.
        var rows = messageRepository.allConversationDays(conversationId, key, otherUserId(conversation, key),
                today.plusDays(1).atStartOfDay());
        PrivateHistoryView.Spark base = countSpark(today, key, rows);

        Map<LocalDate, ConversationDay> byDay = rows.stream().map(row -> new ConversationDay(
                LocalDate.of(((Number) row[0]).intValue(), ((Number) row[1]).intValue(), ((Number) row[2]).intValue()),
                ((Number) row[3]).intValue(), ((Number) row[4]).longValue()))
                .collect(Collectors.toMap(ConversationDay::date, Function.identity()));

        // Longest streak & total active mutual days across full conversation history
        List<LocalDate> mutualDates = byDay.values().stream()
                .filter(d -> d.senders() == 2)
                .map(ConversationDay::date)
                .sorted()
                .toList();
        int longest = 0;
        int cur = 0;
        LocalDate prev = null;
        for (LocalDate d : mutualDates) {
            if (prev != null && prev.plusDays(1).equals(d)) {
                cur++;
            } else {
                cur = 1;
            }
            if (cur > longest) longest = cur;
            prev = d;
        }
        int days = base.days();
        String tier;
        String tierName;
        String tierIcon;
        String tierColor;
        if (days >= 100) {
            tier = "LEGEND_NOVA"; tierName = "传奇火种"; tierIcon = "👑"; tierColor = "#a855f7";
        } else if (days >= 30) {
            tier = "PRO_BLAZE"; tierName = "黄金板友"; tierIcon = "🌟"; tierColor = "#eab308";
        } else if (days >= 7) {
            tier = "STREET_FLAME"; tierName = "刷街烈焰"; tierIcon = "⚡"; tierColor = "#f97316";
        } else if (days >= 3) {
            tier = "OLLIE_SPARK"; tierName = "起跳小火"; tierIcon = "🔥"; tierColor = "#ef4444";
        } else if (days >= 1) {
            tier = "FLINT"; tierName = "初擦火花"; tierIcon = "✨"; tierColor = "#fb923c";
        } else {
            tier = "UNLIT"; tierName = "待点燃"; tierIcon = "✦"; tierColor = "#94a3b8";
        }

        int[] milestones = {3, 7, 14, 30, 60, 100, 365};
        int nextMilestone = 365;
        int prevMilestone = 0;
        for (int m : milestones) {
            if (days < m) {
                nextMilestone = m;
                break;
            }
            prevMilestone = m;
        }
        int daysToNext = Math.max(0, nextMilestone - days);
        int span = Math.max(1, nextMilestone - prevMilestone);
        // Never display 100% while daysToNext > 0 (e.g., 364/365 -> 99%)
        int progress = (days >= 365 || daysToNext == 0)
                ? 100
                : Math.min(99, Math.max(0, (int) Math.round(((double) (days - prevMilestone) / span) * 100.0)));

        String[] weekdays = {"", "周一", "周二", "周三", "周四", "周五", "周六", "周日"};
        List<PrivateMessageUpgradeDtos.SparkDayCell> last7 = new ArrayList<>(7);
        for (int i = 6; i >= 0; i--) {
            LocalDate d = today.minusDays(i);
            ConversationDay row = byDay.get(d);
            boolean lit = row != null && row.senders() == 2;
            boolean mine = lit || (row != null && key.equals(row.firstSender()));
            boolean theirs = lit || (row != null && !key.equals(row.firstSender()));
            last7.add(new PrivateMessageUpgradeDtos.SparkDayCell(
                    d.toString(), weekdays[d.getDayOfWeek().getValue()], lit, mine, theirs, i == 0));
        }

        int hoursLeft = Math.max(1, 24 - now.getHour());
        List<String> prompts = List.of(
                "🔥 今日续火花！今天打算练什么招？",
                "🛹 来打卡续个火花，周末一起刷街吗？",
                "✨ 滴～你的滑板搭子来续今日火花啦！"
        );
        return new PrivateMessageUpgradeDtos.SparkDetailView(
                days, base.todayState(),
                base.throughDate() == null ? null : base.throughDate().toString(),
                base.capped(),
                tier, tierName, tierIcon, tierColor,
                nextMilestone, daysToNext, progress,
                Math.max(longest, days), mutualDates.size(), hoursLeft,
                last7, prompts
        );
    }

    private record ConversationDay(LocalDate date, int senders, long firstSender) {}

    private static PrivateHistoryView.Spark countSpark(LocalDate today, Long key, List<Object[]> rows) {
        var byDay = rows.stream().map(row -> new ConversationDay(
                LocalDate.of(((Number) row[0]).intValue(), ((Number) row[1]).intValue(), ((Number) row[2]).intValue()),
                ((Number) row[3]).intValue(), ((Number) row[4]).longValue()))
                .collect(Collectors.toMap(ConversationDay::date, Function.identity()));
        var todayRow = byDay.get(today);
        boolean both = todayRow != null && todayRow.senders() == 2;
        String state = both ? "BOTH" : todayRow == null ? "NONE" : key == todayRow.firstSender() ? "MINE" : "THEIRS";
        LocalDate end = both ? today : today.minusDays(1);
        int count = 0;
        while (count < 366) {
            var row = byDay.get(end.minusDays(count));
            if (row == null || row.senders() != 2) break;
            count++;
        }
        return new PrivateHistoryView.Spark(count, state, count == 0 ? null : end, count == 366);
    }

    private PrivateHistoryView.Hit historyHit(PrivateMessage message, Long key) {
        String preview = !"text".equals(message.getMessageType()) && message.getAttachmentName() != null
                ? message.getAttachmentName() : message.getContent();
        return new PrivateHistoryView.Hit(message.getMessageId(), key.equals(message.getSenderId()),
                message.getMessageType(), preview, message.getCreateTime());
    }

    @Transactional
    public PrivateMessageSendResponse sendMessage(CurrentUser currentUser, Long conversationId, MessageSendRequest request) {
        Long currentKey = participantKey(currentUser);
        PrivateConversation conversation = requireParticipantForUpdate(conversationId, currentKey);
        if (safetyService != null) {
            safetyService.assertCanSend(conversation, currentKey, otherUserId(conversation, currentKey), false);
        }
        String content = request == null || request.getContent() == null ? "" : request.getContent().trim();
        if (content.isEmpty()) {
            throw new BizException("私信内容不能为空");
        }
        if (content.length() > 1000) {
            throw new BizException("私信内容长度不能超过 1000");
        }
        PrivateMessage message = new PrivateMessage();
        message.setContent(content);
        PrivateMessage original = requireOriginal(conversationId, request.getReplyToMessageId());
        return persistAndPublish(conversation, currentKey, message, original);
    }

    @Transactional
    public PrivateMessageSendResponse sendAttachment(CurrentUser currentUser, Long conversationId,
                                                     MultipartFile file, MultipartFile thumbnail, Long replyToMessageId) {
        Long currentKey = participantKey(currentUser);
        PrivateConversation conversation = requireParticipantForUpdate(conversationId, currentKey);
        if (safetyService != null) {
            safetyService.assertCanSend(conversation, currentKey, otherUserId(conversation, currentKey), true);
        }
        PrivateMessage message = new PrivateMessage();
        PrivateMessage original = requireOriginal(conversationId, replyToMessageId);
        storage.store(file, message);
        if (thumbnail != null) storage.storeThumbnail(thumbnail, message);
        return persistAndPublish(conversation, currentKey, message, original);
    }

    PrivateMessage requireOriginal(Long conversationId, Long id) {
        if (id == null) return null;
        if (id <= 0) throw new BizException("引用的消息不可用");
        return messageRepository.findByConversationIdAndMessageId(conversationId, id)
                .filter(message -> "NORMAL".equals(message.getStatus()))
                .orElseThrow(() -> new BizException("引用的消息不可用"));
    }

    PrivateMessage requireImage(CurrentUser user, long conversationId, long messageId) {
        requireParticipant(conversationId, participantKey(user));
        return messageRepository.findByConversationIdAndMessageId(conversationId, messageId)
                .filter(m -> "NORMAL".equals(m.getStatus())
                        && ("image".equals(m.getMessageType())
                        || ("sticker".equals(m.getMessageType()) && m.getAttachmentKey() != null)))
                .orElseThrow(() -> new BizException("图片不可用"));
    }

    @Transactional
    public void markListened(CurrentUser user, Long conversationId, Long messageId) {
        Long key = participantKey(user);
        requireParticipant(conversationId, key);
        if (messageRepository.markVoiceListened(conversationId, messageId, key) == 0) {
            messageRepository.findByConversationIdAndMessageId(conversationId, messageId)
                    .filter(m -> key.equals(m.getReceiverId()) && "voice".equals(m.getMessageType())
                            && "NORMAL".equals(m.getStatus()) && m.isVoiceListened())
                    .orElseThrow(() -> new BizException("语音消息不可用"));
        }
    }

    public record Attachment(FileSystemResource resource, String name, String type, String messageType) {}

    public Attachment attachment(CurrentUser currentUser, Long conversationId, Long messageId, boolean thumbnail) {
        Long userId = participantKey(currentUser);
        PrivateConversation conversation = conversationRepository.findById(conversationId).orElse(null);
        if (userId < 0 && (conversation == null || !participates(conversation, userId))) {
            throw new AccessDeniedException("无权访问该会话");
        }
        if (conversation == null || !participates(conversation, userId)) {
            return null;
        }
        return messageRepository.findByConversationIdAndMessageId(conversationId, messageId)
                .filter(m -> "NORMAL".equals(m.getStatus()) && m.getAttachmentKey() != null)
                .map(m -> {
                    if (thumbnail) {
                        if (!("video".equals(m.getMessageType()) || "image".equals(m.getMessageType()))) return null;
                        var preview = storage.open(m.getThumbnailKey(), "image/jpeg", m.getThumbnailSize());
                        return preview == null ? null : new Attachment(preview, "thumbnail.jpg", "image/jpeg", m.getMessageType());
                    }
                    FileSystemResource resource = storage.open(m);
                    return resource == null ? null : new Attachment(resource, m.getAttachmentName(), m.getAttachmentType(), m.getMessageType());
                }).orElse(null);
    }

    public Attachment forwardItemAttachment(CurrentUser currentUser, Long conversationId, Long messageId, int itemIndex) {
        if (itemIndex < 0) return null;
        Long userId = participantKey(currentUser);
        PrivateConversation conversation = conversationRepository.findById(conversationId).orElse(null);
        if (userId < 0 && (conversation == null || !participates(conversation, userId))) {
            throw new AccessDeniedException("无权访问该会话");
        }
        if (conversation == null || !participates(conversation, userId)) {
            return null;
        }
        PrivateMessage msg = messageRepository.findByConversationIdAndMessageId(conversationId, messageId)
                .filter(m -> "NORMAL".equals(m.getStatus()) && "forward".equals(m.getMessageType())
                        && m.getPayloadJson() != null && !m.getPayloadJson().isBlank())
                .orElse(null);
        if (msg == null) return null;
        try {
            Map<String, Object> raw = PAYLOAD_MAPPER.readValue(msg.getPayloadJson(), new TypeReference<Map<String, Object>>() {});
            Object itemsObj = raw.get("items");
            if (!(itemsObj instanceof List<?> items) || itemIndex >= items.size()) return null;
            Object entry = items.get(itemIndex);
            if (!(entry instanceof Map<?, ?> item)) return null;
            String storageKey = item.get("_storageKey") instanceof String s ? s : null;
            String type = item.get("attachmentType") instanceof String s ? s : null;
            String name = item.get("attachmentName") instanceof String s ? s : "attachment";
            Long size = item.get("attachmentSize") instanceof Number n ? n.longValue() : null;
            if (storageKey == null || type == null || size == null) return null;
            FileSystemResource resource = storage.open(storageKey, type, size);
            String messageType = item.get("type") instanceof String s ? s : "file";
            return resource == null ? null : new Attachment(resource, name, type, messageType);
        } catch (Exception ex) {
            return null;
        }
    }

    PrivateMessageSendResponse persistAndPublish(PrivateConversation conversation, Long currentKey,
                                                 PrivateMessage message, PrivateMessage original) {
        if (original != null) message.setReplyToMessageId(original.getMessageId());
        message.setConversationId(conversation.getConversationId());
        message.setSenderId(currentKey);
        Long targetKey = otherUserId(conversation, currentKey);
        message.setReceiverId(targetKey);
        String content = message.getContent();
        PrivateMessage saved = messageRepository.save(message);
        conversation.setLastMessageId(saved.getMessageId());
        conversation.setLastMessageContent(preview(content, 200));
        conversation.setLastMessageTime(saved.getCreateTime());
        conversationRepository.save(conversation);
        PrivateMessageView senderView = toMessageView(saved, currentKey, original);
        if (sseService != null) {
            PrivateMessageView receiverView = toMessageView(saved, targetKey, original);
            boolean muted = prefRepository != null && prefRepository
                    .findByConversationIdAndOwnerKey(conversation.getConversationId(), targetKey)
                    .map(PrivateConversationPref::isMuted).orElse(false);
            String senderName = currentKey < 0 ? "管理员"
                    : userRepository.findById(currentKey).map(User::getUsername).orElse("滑友");
            sseService.publishAfterCommit(targetKey, "message.created", Map.of(
                    "conversationId", conversation.getConversationId(),
                    "senderName", senderName,
                    "muted", muted,
                    "message", receiverView
            ));
        }
        return PrivateMessageSendResponse.builder().message(senderView).build();
    }

    public long unreadCount(CurrentUser currentUser) {
        return messageRepository.countByReceiverIdAndReadStatus(participantKey(currentUser), "0");
    }

    @Transactional
    public void markRead(CurrentUser currentUser, Long conversationId, Long lastReadMessageId) {
        Long currentKey = participantKey(currentUser);
        PrivateConversation conversation = requireParticipant(conversationId, currentKey);
        int updated = messageRepository.markConversationMessagesRead(conversation.getConversationId(), currentKey, lastReadMessageId);
        if (prefRepository != null) {
            prefRepository.findByConversationIdAndOwnerKey(conversationId, currentKey).ifPresent(p -> {
                if (p.isManualUnread()) {
                    p.setManualUnread(false);
                    prefRepository.save(p);
                }
            });
        }
        if (updated > 0 && sseService != null) {
            Long otherKey = otherUserId(conversation, currentKey);
            sseService.publishAfterCommit(otherKey, "conversation.read", Map.of(
                    "conversationId", conversationId,
                    "lastReadMessageId", lastReadMessageId == null ? 0L : lastReadMessageId
            ));
        }
    }

    private PrivateConversationView toConversationView(PrivateConversation conversation, Long currentKey,
                                                       User other, String adminAvatar, long unreadCount,
                                                       PrivateConversationPref pref) {
        Long otherKey = otherUserId(conversation, currentKey);
        var builder = PrivateConversationView.builder()
                .conversationId(conversation.getConversationId())
                .otherUserId(Math.abs(otherKey))
                .otherRole(PrivateConversation.roleOf(otherKey))
                .otherUsername(otherKey < 0 ? "管理员" : other == null ? "已注销用户" : other.getUsername())
                .otherAvatar(otherKey < 0 ? adminAvatar : other == null ? null : other.getAvatar())
                .lastMessageContent(conversation.getLastMessageContent())
                .lastMessageTime(conversation.getLastMessageTime())
                .unreadCount(unreadCount)
                .otherSkateStyle(other == null ? null : other.getSkateStyle());
        if (pref != null) {
            builder.pinned(pref.getPinnedAt() != null)
                    .muted(pref.isMuted())
                    .manualUnread(pref.isManualUnread())
                    .remarkName(pref.getRemarkName())
                    .groupTag(pref.getGroupTag());
        }
        if (safetyService != null && otherKey > 0) {
            builder.blockedByMe(safetyService.isBlockedByMe(currentKey, otherKey));
            if (currentKey > 0) {
                builder.mutualFollow(safetyService.isMutualFollow(currentKey, otherKey));
            }
        }
        return builder.build();
    }

    private static String preview(String text, int limit) {
        return text.codePointCount(0, text.length()) > limit
                ? text.substring(0, text.offsetByCodePoints(0, limit)) : text;
    }

    private Reply replySummary(PrivateMessage original, Long currentKey) {
        if (original == null) return new Reply(false, null, null, null, null);
        String type = Objects.requireNonNullElse(original.getMessageType(), "text");
        String preview = switch (type) {
            case "image" -> "[图片]";
            case "voice" -> "[语音]";
            case "video" -> "[视频]";
            case "file" -> "[文件] " + Objects.requireNonNullElse(original.getAttachmentName(), "");
            default -> {
                String text = original.getContent();
                String snippet = preview(text, 80);
                yield snippet.length() < text.length() ? snippet + "…" : snippet;
            }
        };
        return new Reply(true, original.getMessageId(), currentKey.equals(original.getSenderId()), type, preview);
    }

    @SuppressWarnings("unchecked")
    static Object sanitizePayload(Object value) {
        if (value instanceof Map<?, ?> map) {
            Map<String, Object> clean = new LinkedHashMap<>();
            for (Map.Entry<?, ?> entry : map.entrySet()) {
                String k = entry.getKey() == null ? null : String.valueOf(entry.getKey());
                if (k == null || k.startsWith("_")) continue;
                clean.put(k, sanitizePayload(entry.getValue()));
            }
            return clean;
        }
        if (value instanceof List<?> list) {
            List<Object> clean = new ArrayList<>(list.size());
            for (Object item : list) clean.add(sanitizePayload(item));
            return clean;
        }
        return value;
    }

    @SuppressWarnings("unchecked")
    PrivateMessageView toMessageView(PrivateMessage message, Long currentKey, PrivateMessage original) {
        Map<String, Object> payload = null;
        if (message.getPayloadJson() != null && !message.getPayloadJson().isBlank()) {
            try {
                Map<String, Object> raw = PAYLOAD_MAPPER.readValue(message.getPayloadJson(), new TypeReference<Map<String, Object>>() {});
                payload = (Map<String, Object>) sanitizePayload(raw);
            } catch (Exception ignored) {}
        }
        return PrivateMessageView.builder()
                .messageId(message.getMessageId())
                .conversationId(message.getConversationId())
                .senderId(Math.abs(message.getSenderId()))
                .senderRole(PrivateConversation.roleOf(message.getSenderId()))
                .receiverId(Math.abs(message.getReceiverId()))
                .receiverRole(PrivateConversation.roleOf(message.getReceiverId()))
                .mine(currentKey.equals(message.getSenderId()))
                .messageType(message.getMessageType())
                .content(message.getContent())
                .payload(payload)
                .replyTo(message.getReplyToMessageId() == null ? null : replySummary(original, currentKey))
                .attachment(message.getAttachmentKey() == null ? null : new PrivateAttachmentView(
                        message.getAttachmentName(), message.getAttachmentType(), message.getAttachmentSize()))
                .voiceListened("voice".equals(message.getMessageType()) && currentKey.equals(message.getReceiverId())
                        ? message.isVoiceListened() : null)
                .hasThumbnail(("video".equals(message.getMessageType()) || "image".equals(message.getMessageType()))
                        ? message.getThumbnailKey() != null : null)
                .readStatus(message.getReadStatus())
                .status(message.getStatus())
                .createTime(message.getCreateTime())
                .build();
    }

    PrivateConversation requireParticipant(Long conversationId, Long currentKey) {
        PrivateConversation conversation = conversationRepository.findById(conversationId)
                .orElseThrow(() -> new BizException("会话不存在"));
        if (!participates(conversation, currentKey)) {
            if (currentKey < 0) {
                throw new AccessDeniedException("无权访问该会话");
            }
            throw new BizException("无权访问该会话");
        }
        return conversation;
    }

    PrivateConversation requireParticipantForUpdate(Long conversationId, Long currentKey) {
        PrivateConversation conversation = conversationRepository.findByIdForUpdate(conversationId)
                .or(() -> conversationRepository.findById(conversationId))
                .orElseThrow(() -> new BizException("会话不存在"));
        if (!participates(conversation, currentKey)) {
            if (currentKey < 0) {
                throw new AccessDeniedException("无权访问该会话");
            }
            throw new BizException("无权访问该会话");
        }
        return conversation;
    }

    private boolean participates(PrivateConversation conversation, Long userId) {
        return userId.equals(conversation.getUserAId()) || userId.equals(conversation.getUserBId());
    }

    Long otherUserId(PrivateConversation conversation, Long currentKey) {
        return currentKey.equals(conversation.getUserAId()) ? conversation.getUserBId() : conversation.getUserAId();
    }

    // Only private-message columns use this namespace. Legacy positive keys always belong to users.
    static Long participantKey(CurrentUser currentUser) {
        if (currentUser == null || currentUser.id() == null || currentUser.id() <= 0) {
            throw new BizException("用户未登录，请先认证");
        }
        if ("ADMIN".equals(currentUser.role())) {
            return -currentUser.id();
        }
        if ("USER".equals(currentUser.role())) {
            return currentUser.id();
        }
        throw new AccessDeniedException("无权访问私信");
    }
}
