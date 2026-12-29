package com.skatehub.dao;

import com.skatehub.pojo.PrivateMessageStar;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface PrivateMessageStarRepository extends JpaRepository<PrivateMessageStar, Long> {
    List<PrivateMessageStar> findByOwnerKeyOrderByCreateTimeDesc(Long ownerKey);
    List<PrivateMessageStar> findByOwnerKeyAndMessageIdIn(Long ownerKey, Collection<Long> messageIds);
    Optional<PrivateMessageStar> findByOwnerKeyAndMessageId(Long ownerKey, Long messageId);
    void deleteByOwnerKeyAndMessageId(Long ownerKey, Long messageId);
}
