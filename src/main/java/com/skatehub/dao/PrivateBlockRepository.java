package com.skatehub.dao;

import com.skatehub.pojo.PrivateBlock;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface PrivateBlockRepository extends JpaRepository<PrivateBlock, Long> {
    boolean existsByOwnerKeyAndTargetKey(Long ownerKey, Long targetKey);
    Optional<PrivateBlock> findByOwnerKeyAndTargetKey(Long ownerKey, Long targetKey);
    List<PrivateBlock> findByOwnerKeyOrderByCreateTimeDesc(Long ownerKey);
    void deleteByOwnerKeyAndTargetKey(Long ownerKey, Long targetKey);
}
