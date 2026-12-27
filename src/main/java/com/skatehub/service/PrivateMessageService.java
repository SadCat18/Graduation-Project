package com.skatehub.service;

import com.skatehub.dao.PrivateConversationRepository;
import com.skatehub.dao.PrivateMessageRepository;
import com.skatehub.dao.UserRepository;
import com.skatehub.pojo.PrivateConversation;
import com.skatehub.pojo.PrivateMessage;
import com.skatehub.pojo.User;
import com.skatehub.pojo.message.MessageSendRequest;
import com.skatehub.pojo.message.PrivateHistoryView;
import com.skatehub.pojo.message.PrivateMessageTime;
import com.skatehub.pojo.message.PrivateAttachmentView;
import com.skatehub.pojo.message.PrivateConversationPageResponse;
import com.skatehub.pojo.message.PrivateConversationView;
import com.skatehub.pojo.message.PrivateMessagePageResponse;
import com.skatehub.pojo.message.PrivateMessageSendResponse;
import com.skatehub.pojo.message.PrivateMessageView;
import com.skatehub.pojo.message.PrivateMessageView.Reply;
import com.skatehub.util.BizException;
import com.skatehub.util.CurrentUser;
import lombok.RequiredArgsConstructor;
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
                        unreadCounts.getOrDefault(item.getConversationId(), 0L)))
                .toList();
    }

    public PrivateMessagePageResponse listMessages(CurrentUser currentUser, Long conversationId, Long beforeMessageId, int size) {
        Long currentKey = participantKey(currentUser);
        PrivateConversation conversation = requireParticipant(conversationId, currentKey);
        int currentSize = Math.min(Math.max(1, size), 100);
        PageRequest pageRequest = PageRequest.of(0, currentSize);
        Slice<PrivateMessage> messageSlice = messageRepository.visiblePage(
                conversation.getConversationId(), beforeMessageId, pageRequest);
        List<Long> ids = messageSlice.getContent().stream().map(PrivateMessage::getReplyToMessageId)
                .filter(Objects::nonNull).distinct().toList();
        Map<Long, PrivateMessage> originals = ids.isEmpty() ? Map.of()
                : messageRepository.visibleReplies(conversationId, ids).stream()
                        .collect(Collectors.toMap(PrivateMessage::getMessageId, Function.identity()));
        List<PrivateMessageView> list = messageSlice.getContent().stream()
                .map(message -> toMessageView(message, currentKey, message.getReplyToMessageId() == null
                        ? null : originals.get(message.getReplyToMessageId())))
                .toList();
        List<PrivateMessageView> ordered = new ArrayList<>(list);
        Collections.reverse(ordered);
        Long nextBeforeMessageId = messageSlice.hasNext() && !ordered.isEmpty() ? ordered.get(0).getMessageId() : null;
        return PrivateMessagePageResponse.builder()
                .list(ordered)
                .nextBeforeMessageId(nextBeforeMessageId)
                .hasMore(messageSlice.hasNext())
                .build();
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
        PrivateConversation conversation = requireParticipant(conversationId, currentKey);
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
        return persistMessage(conversation, currentKey, message, original);
    }

    @Transactional
    public PrivateMessageSendResponse sendAttachment(CurrentUser currentUser, Long conversationId,
                                                     MultipartFile file, MultipartFile thumbnail, Long replyToMessageId) {
        Long currentKey = participantKey(currentUser);
        PrivateConversation conversation = requireParticipant(conversationId, currentKey);
        PrivateMessage message = new PrivateMessage();
        PrivateMessage original = requireOriginal(conversationId, replyToMessageId);
        storage.store(file, message);
        if (thumbnail != null) storage.storeThumbnail(thumbnail, message);
        return persistMessage(conversation, currentKey, message, original);
    }

    private PrivateMessage requireOriginal(Long conversationId, Long id) {
        if (id == null) return null;
        if (id <= 0) throw new BizException("引用的消息不可用");
        return messageRepository.findByConversationIdAndMessageId(conversationId, id)
                .filter(message -> "NORMAL".equals(message.getStatus()))
                .orElseThrow(() -> new BizException("引用的消息不可用"));
    }

    PrivateMessage requireImage(CurrentUser user, long conversationId, long messageId) {
        requireParticipant(conversationId, participantKey(user));
        return messageRepository.findByConversationIdAndMessageId(conversationId, messageId)
                .filter(m -> "NORMAL".equals(m.getStatus()) && "image".equals(m.getMessageType()))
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

    private PrivateMessageSendResponse persistMessage(PrivateConversation conversation, Long currentKey,
                                                      PrivateMessage message, PrivateMessage original) {
        if (original != null) message.setReplyToMessageId(original.getMessageId());
        message.setConversationId(conversation.getConversationId());
        message.setSenderId(currentKey);
        message.setReceiverId(otherUserId(conversation, currentKey));
        String content = message.getContent();
        PrivateMessage saved = messageRepository.save(message);
        conversation.setLastMessageId(saved.getMessageId());
        conversation.setLastMessageContent(preview(content, 200));
        conversation.setLastMessageTime(saved.getCreateTime());
        conversationRepository.save(conversation);
        return PrivateMessageSendResponse.builder()
                .message(toMessageView(saved, currentKey, original))
                .build();
    }

    public long unreadCount(CurrentUser currentUser) {
        return messageRepository.countByReceiverIdAndReadStatus(participantKey(currentUser), "0");
    }

    @Transactional
    public void markRead(CurrentUser currentUser, Long conversationId, Long lastReadMessageId) {
        Long currentKey = participantKey(currentUser);
        PrivateConversation conversation = requireParticipant(conversationId, currentKey);
        messageRepository.markConversationMessagesRead(conversation.getConversationId(), currentKey, lastReadMessageId);
    }

    private PrivateConversationView toConversationView(PrivateConversation conversation, Long currentKey,
                                                       User other, String adminAvatar, long unreadCount) {
        Long otherUserId = otherUserId(conversation, currentKey);
        return PrivateConversationView.builder()
                .conversationId(conversation.getConversationId())
                .otherUserId(Math.abs(otherUserId))
                .otherRole(PrivateConversation.roleOf(otherUserId))
                .otherUsername(otherUserId < 0 ? "管理员" : other == null ? "已注销用户" : other.getUsername())
                .otherAvatar(otherUserId < 0 ? adminAvatar : other == null ? null : other.getAvatar())
                .lastMessageContent(conversation.getLastMessageContent())
                .lastMessageTime(conversation.getLastMessageTime())
                .unreadCount(unreadCount)
                .build();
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

    private PrivateMessageView toMessageView(PrivateMessage message, Long currentKey, PrivateMessage original) {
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

    private PrivateConversation requireParticipant(Long conversationId, Long currentKey) {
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

    private boolean participates(PrivateConversation conversation, Long userId) {
        return userId.equals(conversation.getUserAId()) || userId.equals(conversation.getUserBId());
    }

    private Long otherUserId(PrivateConversation conversation, Long currentKey) {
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
