package com.skatehub.dao;

import com.skatehub.pojo.PrivateMessageReaction;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface PrivateMessageReactionRepository extends JpaRepository<PrivateMessageReaction, Long> {
    List<PrivateMessageReaction> findByMessageIdIn(Collection<Long> messageIds);
    List<PrivateMessageReaction> findByMessageId(Long messageId);
    Optional<PrivateMessageReaction> findByMessageIdAndUserKey(Long messageId, Long userKey);
}
