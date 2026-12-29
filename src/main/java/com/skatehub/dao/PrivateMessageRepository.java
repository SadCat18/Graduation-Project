package com.skatehub.dao;

import com.skatehub.pojo.PrivateMessage;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDateTime;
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

    @Query("""
            SELECT m FROM PrivateMessage m
            WHERE m.conversationId = :id AND m.status = 'NORMAL'
              AND (:before IS NULL OR m.messageId < :before)
              AND (:kind = 'all' OR (:kind = 'text' AND m.messageType = 'text')
                 OR (:kind = 'media' AND m.messageType IN ('image', 'video'))
                 OR (:kind = 'file' AND m.messageType = 'file')
                 OR (:kind = 'voice' AND m.messageType = 'voice'))
              AND (:keyword = '' OR (m.messageType = 'text' AND LOCATE(LOWER(:keyword), LOWER(m.content)) > 0)
                 OR LOCATE(LOWER(:keyword), LOWER(COALESCE(m.attachmentName,''))) > 0)
            ORDER BY m.messageId DESC
            """)
    Slice<PrivateMessage> searchHistory(@Param("id") Long id, @Param("before") Long before,
                                       @Param("keyword") String keyword, @Param("kind") String kind,
                                       Pageable pageable);

    @Query("""
            SELECT m FROM PrivateMessage m WHERE m.conversationId = :id
              AND m.status = 'NORMAL' AND m.messageId > :after ORDER BY m.messageId ASC
            """)
    List<PrivateMessage> visibleAfter(@Param("id") Long id, @Param("after") Long after, Pageable pageable);

    // Both production MySQL DATETIME and test H2 store these values as Shanghai wall time.
    // Native date extraction avoids Hibernate's LOCAL_DATE_TIME type validation for EXTRACT.
    @Query(value = """
            SELECT YEAR(create_time), MONTH(create_time), DAY(create_time),
                   COUNT(DISTINCT sender_id), MIN(sender_id)
            FROM tb_private_message WHERE conversation_id = :id AND status = 'NORMAL'
              AND (sender_id = :me OR sender_id = :other)
              AND create_time >= :start AND create_time < :end
            GROUP BY YEAR(create_time), MONTH(create_time), DAY(create_time)
            """, nativeQuery = true)
    List<Object[]> conversationDays(@Param("id") Long id, @Param("me") Long me,
                                    @Param("other") Long other,
                                    @Param("start") LocalDateTime start, @Param("end") LocalDateTime end);

    @Query(value = """
            SELECT YEAR(create_time), MONTH(create_time), DAY(create_time),
                   COUNT(DISTINCT sender_id), MIN(sender_id)
            FROM tb_private_message WHERE conversation_id = :id AND status = 'NORMAL'
              AND (sender_id = :me OR sender_id = :other)
              AND create_time < :end
            GROUP BY YEAR(create_time), MONTH(create_time), DAY(create_time)
            """, nativeQuery = true)
    List<Object[]> allConversationDays(@Param("id") Long id, @Param("me") Long me,
                                       @Param("other") Long other,
                                       @Param("end") LocalDateTime end);

    boolean existsByAttachmentKey(String attachmentKey);

    @Query("""
            SELECT m FROM PrivateMessage m
            WHERE m.conversationId = :conversationId
              AND m.status = 'NORMAL'
              AND m.messageId > :minId
              AND (:senderFilter = 'all'
                   OR (:senderFilter = 'mine' AND m.senderId = :viewerKey)
                   OR (:senderFilter = 'other' AND m.senderId <> :viewerKey))
              AND (:fromTime IS NULL OR m.createTime >= :fromTime)
              AND (:toTime IS NULL OR m.createTime < :toTime)
              AND (:typeFilter = 'all'
                   OR (:typeFilter = 'image' AND m.messageType IN ('image', 'video'))
                   OR (:typeFilter = 'file' AND m.messageType = 'file')
                   OR (:typeFilter = 'card' AND m.messageType IN ('card', 'forward'))
                   OR (:typeFilter = 'link' AND m.messageType = 'text'
                       AND (LOCATE('http://', COALESCE(m.content, '')) > 0 OR LOCATE('https://', COALESCE(m.content, '')) > 0))
                   OR (:typeFilter NOT IN ('all', 'image', 'file', 'card', 'link') AND m.messageType = :typeFilter))
              AND (:keyword = ''
                   OR LOCATE(LOWER(:keyword), LOWER(COALESCE(m.content, ''))) > 0
                   OR LOCATE(LOWER(:keyword), LOWER(COALESCE(m.attachmentName, ''))) > 0
                   OR LOCATE(LOWER(:keyword), LOWER(COALESCE(m.payloadJson, ''))) > 0)
            ORDER BY m.messageId DESC
            """)
    Page<PrivateMessage> searchMessagesPaged(@Param("conversationId") Long conversationId,
                                             @Param("minId") long minId,
                                             @Param("viewerKey") Long viewerKey,
                                             @Param("senderFilter") String senderFilter,
                                             @Param("typeFilter") String typeFilter,
                                             @Param("keyword") String keyword,
                                             @Param("fromTime") LocalDateTime fromTime,
                                             @Param("toTime") LocalDateTime toTime,
                                             Pageable pageable);

    long countByReceiverIdAndReadStatus(Long receiverId, String readStatus);

    long countByConversationIdAndReceiverIdAndReadStatus(Long conversationId, Long receiverId, String readStatus);

    long countByConversationIdAndSenderIdAndStatus(Long conversationId, Long senderId, String status);

    @Modifying
    @Query("""
            UPDATE PrivateMessage m
            SET m.readStatus = '1'
            WHERE m.receiverId = :receiverId
              AND m.readStatus = '0'
            """)
    int markAllMessagesRead(@Param("receiverId") Long receiverId);

    @Query("""
            SELECT m FROM PrivateMessage m
            WHERE m.conversationId = :conversationId AND m.status = 'NORMAL'
              AND m.messageId > :afterId
              AND (:before IS NULL OR m.messageId < :before)
            ORDER BY m.messageId DESC
            """)
    Slice<PrivateMessage> visiblePageAfter(@Param("conversationId") Long conversationId,
                                           @Param("afterId") long afterId,
                                           @Param("before") Long before,
                                           Pageable pageable);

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
