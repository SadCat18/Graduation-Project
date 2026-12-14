package com.skatehub.service;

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
    private static final int LIMIT = 32;
    private final PrivateStickerRepository stickers;
    private final PrivateMessageService messages;
    private final PrivateAttachmentStorage storage;

    public record Item(long stickerId, String contentType, long size) {
        static Item of(PrivateSticker s) {
            return new Item(s.getStickerId(), s.getContentType(), s.getByteSize());
        }
    }
    public record CollectionView(int limit, List<Item> list) {}
    public record Image(FileSystemResource resource, String type) {}

    public CollectionView list(CurrentUser user) {
        return new CollectionView(LIMIT, stickers.findByOwnerKeyOrderByStickerIdDesc(participantKey(user))
                .stream().map(Item::of).toList());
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
        if (resource == null || !("image/png".equals(type) || "image/jpeg".equals(type))
                || original.getAttachmentSize() > FileStorageService.MAX_IMAGE_SIZE) {
            throw new BizException("图片不可用");
        }
        long size = original.getAttachmentSize();
        String key = storage.save(resource, size, type, "image/png".equals(type) ? "png" : "jpg");
        return add(user, current, key, type, size);
    }

    private List<PrivateSticker> available(CurrentUser user) {
        var current = stickers.findByOwnerKeyOrderByStickerIdDesc(participantKey(user));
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
        stickers.delete(sticker);
        storage.removeAfterCommit(sticker.getStorageKey());
    }
}
