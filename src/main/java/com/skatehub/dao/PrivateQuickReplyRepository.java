package com.skatehub.dao;

import com.skatehub.pojo.PrivateQuickReply;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface PrivateQuickReplyRepository extends JpaRepository<PrivateQuickReply, Long> {
    List<PrivateQuickReply> findByOwnerKeyOrderBySortOrderAscReplyIdAsc(Long ownerKey);
    Optional<PrivateQuickReply> findByOwnerKeyAndReplyId(Long ownerKey, Long replyId);
    long countByOwnerKey(Long ownerKey);
}
