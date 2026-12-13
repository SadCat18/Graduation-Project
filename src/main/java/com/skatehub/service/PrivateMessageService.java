package com.skatehub.service;

import com.skatehub.dao.PrivateConversationRepository;
import com.skatehub.dao.PrivateMessageRepository;
import com.skatehub.dao.UserRepository;
import com.skatehub.pojo.PrivateConversation;
import com.skatehub.pojo.PrivateMessage;
import com.skatehub.pojo.User;
import com.skatehub.pojo.message.MessageSendRequest;
import com.skatehub.pojo.message.PrivateAttachmentView;
import com.skatehub.pojo.message.PrivateConversationPageResponse;
import com.skatehub.pojo.message.PrivateConversationView;
import com.skatehub.pojo.message.PrivateMessagePageResponse;
import com.skatehub.pojo.message.PrivateMessageSendResponse;
import com.skatehub.pojo.message.PrivateMessageView;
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

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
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
        userRepository.findById(targetUserId).orElseThrow(() -> new BizException("目标用户不存在"));
        Long userAId = Math.min(currentKey, targetUserId);
        Long userBId = Math.max(currentKey, targetUserId);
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
                        unreadCounts.getOrDefault(item.getConversationId(), 0L)))
                .toList();
    }

    public PrivateMessagePageResponse listMessages(CurrentUser currentUser, Long conversationId, Long beforeMessageId, int size) {
        Long currentKey = participantKey(currentUser);
        PrivateConversation conversation = requireParticipant(conversationId, currentKey);
        int currentSize = Math.min(Math.max(1, size), 100);
        PageRequest pageRequest = PageRequest.of(0, currentSize);
        Slice<PrivateMessage> messageSlice = beforeMessageId == null
                ? messageRepository.findByConversationIdOrderByMessageIdDesc(conversation.getConversationId(), pageRequest)
                : messageRepository.findByConversationIdAndMessageIdLessThanOrderByMessageIdDesc(
                        conversation.getConversationId(), beforeMessageId, pageRequest);
        List<PrivateMessageView> list = messageSlice.getContent().stream()
                .map(message -> toMessageView(message, currentKey))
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

    @Transactional
    public PrivateMessageSendResponse sendMessage(CurrentUser currentUser, Long conversationId, MessageSendRequest request) {
        Long currentKey = participantKey(currentUser);
        PrivateConversation conversation = requireParticipant(conversationId, currentKey);
        String content = request == null ? "" : String.valueOf(request.getContent()).trim();
        if (content.isEmpty()) {
            throw new BizException("私信内容不能为空");
        }
        if (content.length() > 1000) {
            throw new BizException("私信内容长度不能超过 1000");
        }
        PrivateMessage message = new PrivateMessage();
        message.setContent(content);
        return persistMessage(conversation, currentKey, message);
    }

    @Transactional
    public PrivateMessageSendResponse sendAttachment(CurrentUser currentUser, Long conversationId, MultipartFile file) {
        Long currentKey = participantKey(currentUser);
        PrivateConversation conversation = requireParticipant(conversationId, currentKey);
        PrivateMessage message = new PrivateMessage();
        storage.store(file, message);
        return persistMessage(conversation, currentKey, message);
    }

    public record Attachment(FileSystemResource resource, String name, String type) {}

    public Attachment attachment(CurrentUser currentUser, Long conversationId, Long messageId) {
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
                    FileSystemResource resource = storage.open(m);
                    return resource == null ? null : new Attachment(resource, m.getAttachmentName(), m.getAttachmentType());
                }).orElse(null);
    }

    private PrivateMessageSendResponse persistMessage(PrivateConversation conversation, Long currentKey,
                                                      PrivateMessage message) {
        message.setConversationId(conversation.getConversationId());
        message.setSenderId(currentKey);
        message.setReceiverId(otherUserId(conversation, currentKey));
        String content = message.getContent();
        PrivateMessage saved = messageRepository.save(message);
        conversation.setLastMessageId(saved.getMessageId());
        conversation.setLastMessageContent(content.length() > 200 ? content.substring(0, 200) : content);
        conversation.setLastMessageTime(saved.getCreateTime());
        conversationRepository.save(conversation);
        return PrivateMessageSendResponse.builder()
                .message(toMessageView(saved, currentKey))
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
                                                       User other, long unreadCount) {
        Long otherUserId = otherUserId(conversation, currentKey);
        return PrivateConversationView.builder()
                .conversationId(conversation.getConversationId())
                .otherUserId(Math.abs(otherUserId))
                .otherRole(PrivateConversation.roleOf(otherUserId))
                .otherUsername(otherUserId < 0 ? "管理员" : other == null ? "已注销用户" : other.getUsername())
                .otherAvatar(other == null ? null : other.getAvatar())
                .lastMessageContent(conversation.getLastMessageContent())
                .lastMessageTime(conversation.getLastMessageTime())
                .unreadCount(unreadCount)
                .build();
    }

    private PrivateMessageView toMessageView(PrivateMessage message, Long currentKey) {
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
                .attachment(message.getAttachmentKey() == null ? null : new PrivateAttachmentView(
                        message.getAttachmentName(), message.getAttachmentType(), message.getAttachmentSize()))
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
    private Long participantKey(CurrentUser currentUser) {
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
