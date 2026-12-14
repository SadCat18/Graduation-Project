package com.skatehub.dao;

import com.skatehub.pojo.PrivateMessage;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface PrivateMessageRepository extends JpaRepository<PrivateMessage, Long> {

    Optional<PrivateMessage> findByConversationIdAndMessageId(Long conversationId, Long messageId);

    List<PrivateMessage> findByConversationIdOrderByCreateTimeAsc(Long conversationId);

    @Query("""
            SELECT m FROM PrivateMessage m
            WHERE m.conversationId = :conversationId AND m.status = 'NORMAL'
              AND (:before IS NULL OR m.messageId < :before)
            ORDER BY m.messageId DESC
            """)
    Slice<PrivateMessage> visiblePage(@Param("conversationId") Long conversationId,
                                      @Param("before") Long before, Pageable pageable);

    @Query("""
            SELECT m FROM PrivateMessage m
            WHERE m.conversationId = :conversationId AND m.status = 'NORMAL' AND m.messageId IN :ids
            """)
    List<PrivateMessage> visibleReplies(@Param("conversationId") Long conversationId,
                                        @Param("ids") Collection<Long> ids);

    long countByReceiverIdAndReadStatus(Long receiverId, String readStatus);

    long countByConversationIdAndReceiverIdAndReadStatus(Long conversationId, Long receiverId, String readStatus);

    @Query("""
            SELECT m.conversationId AS conversationId, COUNT(m) AS unreadCount
            FROM PrivateMessage m
            WHERE m.receiverId = :receiverId
              AND m.readStatus = '0'
              AND m.conversationId IN :conversationIds
            GROUP BY m.conversationId
            """)
    List<ConversationUnreadCount> countUnreadByConversationIds(@Param("conversationIds") Collection<Long> conversationIds,
                                                               @Param("receiverId") Long receiverId);

    @Modifying
    @Query("""
            UPDATE PrivateMessage m
            SET m.readStatus = '1'
            WHERE m.conversationId = :conversationId
              AND m.receiverId = :receiverId
              AND m.readStatus = '0'
              AND (:lastReadMessageId IS NULL OR m.messageId <= :lastReadMessageId)
            """)
    int markConversationMessagesRead(@Param("conversationId") Long conversationId,
                                     @Param("receiverId") Long receiverId,
                                     @Param("lastReadMessageId") Long lastReadMessageId);

    @Modifying
    @Query("""
            UPDATE PrivateMessage m SET m.voiceListened = true
            WHERE m.conversationId = :conversationId AND m.messageId = :messageId
              AND m.receiverId = :receiverId AND m.messageType = 'voice'
              AND m.status = 'NORMAL' AND m.voiceListened = false
            """)
    int markVoiceListened(@Param("conversationId") Long conversationId, @Param("messageId") Long messageId,
                          @Param("receiverId") Long receiverId);

    interface ConversationUnreadCount {
        Long getConversationId();

        long getUnreadCount();
    }
}
