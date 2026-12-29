package com.skatehub.service;

import com.skatehub.dao.PrivateMessageRepository;
import com.skatehub.dao.PrivateStickerRepository;
import com.skatehub.pojo.PrivateMessage;
import com.skatehub.pojo.PrivateSticker;
import com.skatehub.util.BizException;
import com.skatehub.util.CurrentUser;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.FileSystemResource;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.OutputStream;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.List;
import java.util.stream.IntStream;

import static com.skatehub.service.PrivateMessageService.participantKey;

@Service
@RequiredArgsConstructor
public class PrivateStickerService {
    private static final int LIMIT = 100;
    private final PrivateStickerRepository stickers;
    private final PrivateMessageRepository messageRepository;
    private final PrivateMessageService messages;
    private final PrivateAttachmentStorage storage;

    public record Item(long stickerId, String contentType, long size, long sortOrder, String label) {
        static Item of(PrivateSticker s) {
            return new Item(s.getStickerId(), s.getContentType(), s.getByteSize(), s.getSortOrder(), s.getLabel());
        }
    }
    public record CollectionView(int limit, List<Item> list) {}
    public record Image(FileSystemResource resource, String type) {}
    public record CopiedSticker(long stickerId, String storageKey, String contentType, long byteSize, String label) {}

    public CopiedSticker copyForMessage(CurrentUser user, long stickerId) {
        PrivateSticker owned = requireOwned(user, stickerId);
        var resource = storage.open(owned.getStorageKey(), owned.getContentType(), owned.getByteSize());
        if (resource == null) throw new BizException("表情文件不可用");
        // Reuse the existing immutable storage key without duplicating bytes on disk;
        // remove() checks active message/sticker references before deleting the physical file.
        return new CopiedSticker(owned.getStickerId(), owned.getStorageKey(), owned.getContentType(), owned.getByteSize(), owned.getLabel());
    }

    public CollectionView list(CurrentUser user) {
        return new CollectionView(LIMIT, stickers.findByOwnerKeyOrderBySortOrderDescStickerIdDesc(participantKey(user))
                .stream().map(Item::of).toList());
    }

    public PrivateSticker requireOwned(CurrentUser user, long stickerId) {
        return stickers.findByOwnerKeyAndStickerId(participantKey(user), stickerId)
                .orElseThrow(() -> new BizException("表情不存在"));
    }

    @Transactional
    public Item update(CurrentUser user, long stickerId, Boolean pinToTop, String label) {
        PrivateSticker s = requireOwned(user, stickerId);
        if (Boolean.TRUE.equals(pinToTop)) {
            long maxOrder = stickers.findByOwnerKeyOrderBySortOrderDescStickerIdDesc(participantKey(user))
                    .stream().mapToLong(PrivateSticker::getSortOrder).max().orElse(0L);
            s.setSortOrder(Math.max(System.currentTimeMillis(), maxOrder + 1));
        }
        if (label != null) {
            String trimmed = label.trim();
            if (trimmed.length() > 32) throw new BizException("表情标签最多 32 个字符");
            s.setLabel(trimmed.isEmpty() ? null : trimmed);
        }
        return Item.of(stickers.save(s));
    }

    public Image image(CurrentUser user, long id) {
        return stickers.findByOwnerKeyAndStickerId(participantKey(user), id).map(s -> {
            var resource = storage.open(s.getStorageKey(), s.getContentType(), s.getByteSize());
            return resource == null ? null : new Image(resource, s.getContentType());
        }).orElse(null);
    }

    @Transactional
    public Item upload(CurrentUser user, MultipartFile file) {
        var current = available(user);
        var image = new PrivateMessage();
        storage.store(file, image, true);
        return add(user, current, image.getAttachmentKey(), image.getAttachmentType(), image.getAttachmentSize());
    }

    @Transactional
    public Item collect(CurrentUser user, long conversationId, long messageId) {
        var original = messages.requireImage(user, conversationId, messageId);
        var current = available(user);
        var resource = storage.open(original);
        String type = original.getAttachmentType();
        if (resource == null || !("image/png".equals(type) || "image/jpeg".equals(type)
                || "image/gif".equals(type) || "image/webp".equals(type))
                || original.getAttachmentSize() > FileStorageService.MAX_IMAGE_SIZE) {
            throw new BizException("图片不可用");
        }
        long size = original.getAttachmentSize();
        String ext = switch (type) {
            case "image/png" -> "png";
            case "image/gif" -> "gif";
            case "image/webp" -> "webp";
            default -> "jpg";
        };
        String key = storage.save(resource, size, type, ext);
        return add(user, current, key, type, size);
    }

    private List<PrivateSticker> available(CurrentUser user) {
        var current = stickers.findByOwnerKeyOrderBySortOrderDescStickerIdDesc(participantKey(user));
        if (current.size() >= LIMIT) throw new BizException("常用表情已满");
        return current;
    }

    private Item add(CurrentUser user, List<PrivateSticker> current, String key, String type, long size) {
        String hash = digest(storage.open(key, type, size));
        if (current.stream().anyMatch(s -> hash.equals(s.getContentHash()))) {
            throw new BizException("该表情已添加");
        }
        // Unique owner/slot and owner/hash constraints also bound concurrent writes.
        int slot = IntStream.range(0, LIMIT)
                .filter(i -> current.stream().noneMatch(s -> s.getSlotIndex() == i)).findFirst().orElseThrow();
        var sticker = new PrivateSticker();
        sticker.setOwnerKey(participantKey(user));
        sticker.setSlotIndex(slot);
        sticker.setContentHash(hash);
        sticker.setContentType(type);
        sticker.setByteSize(size);
        sticker.setStorageKey(key);
        try {
            return Item.of(stickers.saveAndFlush(sticker));
        } catch (DataIntegrityViolationException conflict) {
            throw new BizException("表情集合已变化，请刷新后重试");
        }
    }

    private static String digest(FileSystemResource resource) {
        if (resource == null) throw new BizException("图片不可用");
        try {
            var sha = MessageDigest.getInstance("SHA-256");
            try (var in = new DigestInputStream(resource.getInputStream(), sha)) {
                in.transferTo(OutputStream.nullOutputStream());
            }
            return HexFormat.of().formatHex(sha.digest());
        } catch (IOException e) {
            throw new BizException("图片读取失败");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    @Transactional
    public void remove(CurrentUser user, long id) {
        var sticker = stickers.findByOwnerKeyAndStickerId(participantKey(user), id)
                .orElseThrow(() -> new BizException("表情不存在"));
        String key = sticker.getStorageKey();
        stickers.delete(sticker);
        stickers.flush();
        if (!messageRepository.existsByAttachmentKey(key) && !stickers.existsByStorageKeyAndStickerIdNot(key, id)) {
            storage.removeAfterCommit(key);
        }
    }
}
