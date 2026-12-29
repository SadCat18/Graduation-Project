package com.skatehub.dao;

import com.skatehub.pojo.PrivateSticker;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface PrivateStickerRepository extends JpaRepository<PrivateSticker, Long> {
    List<PrivateSticker> findByOwnerKeyOrderByStickerIdDesc(long ownerKey);
    List<PrivateSticker> findByOwnerKeyOrderBySortOrderDescStickerIdDesc(long ownerKey);
    Optional<PrivateSticker> findByOwnerKeyAndStickerId(long ownerKey, long stickerId);
    boolean existsByStorageKeyAndStickerIdNot(String storageKey, Long stickerId);
}
