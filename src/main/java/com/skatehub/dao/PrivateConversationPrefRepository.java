package com.skatehub.dao;

import com.skatehub.pojo.PrivateConversationPref;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface PrivateConversationPrefRepository extends JpaRepository<PrivateConversationPref, Long> {
    Optional<PrivateConversationPref> findByConversationIdAndOwnerKey(Long conversationId, Long ownerKey);
    List<PrivateConversationPref> findByOwnerKey(Long ownerKey);
    List<PrivateConversationPref> findByOwnerKeyAndConversationIdIn(Long ownerKey, Collection<Long> conversationIds);
}
