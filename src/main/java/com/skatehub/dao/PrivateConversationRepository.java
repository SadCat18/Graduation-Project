package com.skatehub.dao;

import com.skatehub.pojo.PrivateConversation;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface PrivateConversationRepository extends JpaRepository<PrivateConversation, Long> {

    interface AdminAvatar {
        Long getAdminId();
        String getAvatar();
    }

    @Query("SELECT a.adminId AS adminId, a.avatar AS avatar FROM Admin a WHERE a.adminId IN :ids AND a.avatar IS NOT NULL")
    List<AdminAvatar> findAdminAvatars(@Param("ids") List<Long> ids);

    Optional<PrivateConversation> findByUserAIdAndUserBId(Long userAId, Long userBId);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT c FROM PrivateConversation c WHERE c.conversationId = :id")
    Optional<PrivateConversation> findByIdForUpdate(@Param("id") Long id);

    @Query("""
            SELECT c
            FROM PrivateConversation c
            WHERE c.userAId = :userId OR c.userBId = :userId
            ORDER BY COALESCE(c.lastMessageTime, c.updateTime, c.createTime) DESC
            """)
    List<PrivateConversation> findByUserIdOrderByLastMessageTimeDesc(@Param("userId") Long userId);

    @Query("""
            SELECT c
            FROM PrivateConversation c
            WHERE (c.userAId = :userId OR c.userBId = :userId)
              AND (:unreadOnly = false OR EXISTS (
                  SELECT 1
                  FROM PrivateMessage m
                  WHERE m.conversationId = c.conversationId
                    AND m.receiverId = :userId
                    AND m.readStatus = '0'
              ))
              AND (:keyword = '' OR LOWER(COALESCE(c.lastMessageContent, '')) LIKE LOWER(CONCAT('%', :keyword, '%'))
                   OR (c.userBId = :userId AND c.userAId < 0 AND '管理员' LIKE CONCAT('%', :keyword, '%'))
                   OR EXISTS (
                       SELECT 1
                       FROM User u
                       WHERE u.userId = CASE WHEN c.userAId = :userId THEN c.userBId ELSE c.userAId END
                         AND LOWER(u.username) LIKE LOWER(CONCAT('%', :keyword, '%'))
                   ))
            ORDER BY COALESCE(c.lastMessageTime, c.updateTime, c.createTime) DESC
            """)
    Page<PrivateConversation> searchByUserId(@Param("userId") Long userId,
                                             @Param("keyword") String keyword,
                                             @Param("unreadOnly") boolean unreadOnly,
                                             Pageable pageable);
}
