package com.skatehub.service;

import com.skatehub.pojo.PrivateMessage;
import com.skatehub.util.BizException;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.InputStreamSource;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.multipart.MultipartFile;

import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;
import javax.imageio.stream.MemoryCacheImageOutputStream;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;

@Service
@Slf4j
public class PrivateAttachmentStorage {
    private static final String OFFICE = "application/vnd.openxmlformats-officedocument.";
    private static final Map<String, String> TYPES = Map.ofEntries(
            Map.entry("jpg", "image/jpeg"),
            Map.entry("jpeg", "image/jpeg"),
            Map.entry("png", "image/png"),
            Map.entry("txt", "text/plain"),
            Map.entry("md", "text/plain"),
            Map.entry("pdf", "application/pdf"),
            Map.entry("docx", OFFICE + "wordprocessingml.document"),
            Map.entry("xlsx", OFFICE + "spreadsheetml.sheet"),
            Map.entry("pptx", OFFICE + "presentationml.presentation"),
            Map.entry("zip", "application/zip"),
            Map.entry("mp4", "video/mp4"),
            Map.entry("mov", "video/quicktime"),
            Map.entry("m4v", "video/mp4"),
            Map.entry("webm", "video/webm"),
            Map.entry("wav", "audio/wav"));
    private static final Pattern ACTIVE_PDF = Pattern.compile(
            "/(?:JS|JavaScript|Launch|EmbeddedFile|RichMedia|XFA|Encrypt)\\b");
    private final Path directory;

    public PrivateAttachmentStorage(@Value("${PRIVATE_MESSAGE_DIR:}") String directory) {
        this.directory = directory.isBlank() ? null : Path.of(directory).toAbsolutePath().normalize();
    }

    void store(MultipartFile file, PrivateMessage message) {
        store(file, message, false);
    }

    void store(MultipartFile file, PrivateMessage message, boolean imagesOnly) {
        String name = file.getOriginalFilename();
        if (name == null || name.isBlank() || name.length() > 150 || !name.equals(name.strip())
                || name.startsWith(".") || name.matches("(?s).*[\\\\/:*?\"<>|\\p{Cc}\\p{Cf}].*")) {
            throw new BizException("文件名不合法");
        }
        String ext = name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        String type = TYPES.get(ext);
        if (!name.contains(".") || type == null) {
            throw new BizException("不支持此文件格式");
        }
        boolean image = type.startsWith("image/");
        if (imagesOnly && !image) throw new BizException("仅支持 PNG 或 JPEG 图片");
        boolean voice = "wav".equals(ext);
        if (voice) {
            long bytes = file.getSize() - 44;
            if (!type.equalsIgnoreCase(file.getContentType())) throw new BizException("语音必须使用 audio/wav");
            if (bytes < 16_000 || bytes > 1_920_000 || bytes % 2 != 0) {
                throw new BizException("语音必须为 0.5 至 60 秒的完整 PCM 录音");
            }
        }
        boolean video = type.startsWith("video/");
        String declared = file.getContentType();
        if (video) {
            if (file.isEmpty() || file.getSize() > 2L * 1024 * 1024 * 1024) {
                throw new BizException("视频不能为空且不能超过 2 GiB");
            }
            // MediaRecorder may append a codecs parameter. Store only the canonical media type.
            declared = declared == null ? "" : declared.split(";", 2)[0].trim();
            if ("m4v".equals(ext) && "video/x-m4v".equalsIgnoreCase(declared)) declared = type;
            if (!type.equalsIgnoreCase(declared)) throw new BizException("视频类型与扩展名不匹配");
        } else if (file.isEmpty() || file.getSize() > (image ? FileStorageService.MAX_IMAGE_SIZE : 20L * 1024 * 1024)) {
            throw new BizException(image ? "图片不能为空且不能超过 10 MiB" : "文件不能为空且不能超过 20 MiB");
        }
        if (!video && declared != null && !declared.isBlank() && !"application/octet-stream".equalsIgnoreCase(declared)
                && !("zip".equals(ext) && "application/x-zip-compressed".equalsIgnoreCase(declared))
                && !(type.startsWith(OFFICE) && "application/zip".equalsIgnoreCase(declared))
                && !type.equalsIgnoreCase(declared) && !("md".equals(ext) && "text/markdown".equalsIgnoreCase(declared))) {
            throw new BizException("文件类型与扩展名不匹配");
        }

        String key = save(file, file.getSize(), type, ext);
        message.setAttachmentKey(key);
        message.setAttachmentName(name);
        message.setAttachmentType(type);
        message.setAttachmentSize(file.getSize());
        if (video) {
            message.setMessageType("video");
            message.setContent("[视频]");
        } else {
            message.setMessageType(voice ? "voice" : image ? "image" : "file");
            message.setContent(voice ? "[语音]" : image ? "[图片]" : "[文件] " + name);
        }
    }

    void storeThumbnail(MultipartFile file, PrivateMessage message) {
        String name = file.getOriginalFilename();
        if (!("video".equals(message.getMessageType()) || "image".equals(message.getMessageType()))
                || !"image/jpeg".equalsIgnoreCase(file.getContentType())
                || name == null || !name.matches("(?i)[^/\\\\\\p{Cc}]+\\.jpe?g") || file.isEmpty()
                || file.getSize() > 256 * 1024) {
            throw new BizException("仅图片和视频可附带不超过 256 KiB 的 JPEG 缩略图");
        }
        byte[] jpeg = encodeThumbnail(file);
        message.setThumbnailKey(save(() -> new ByteArrayInputStream(jpeg), jpeg.length, "image/jpeg", "jpg"));
        message.setThumbnailSize((long) jpeg.length);
    }

    private static byte[] encodeThumbnail(MultipartFile file) {
        var reader = ImageIO.getImageReadersByFormatName("JPEG").next();
        try (var raw = file.getInputStream(); var in = new MemoryCacheImageInputStream(raw)) {
            reader.setInput(in, true, true);
            reader.addIIOReadWarningListener((source, warning) -> {
                throw new BizException("缩略图数据不完整");
            });
            int width = reader.getWidth(0), height = reader.getHeight(0);
            if (width < 1 || width > 640 || height < 1 || height > 640) {
                throw new BizException("缩略图宽高均不能超过 640 像素");
            }
            // Encode only pixels, discarding metadata, profiles and trailing input bytes.
            BufferedImage decoded = reader.read(0);
            var rgb = new BufferedImage(width, height, BufferedImage.TYPE_INT_RGB);
            rgb.setRGB(0, 0, width, height, decoded.getRGB(0, 0, width, height, null, 0, width), 0, width);
            var bytes = new ByteArrayOutputStream();
            try (var out = new MemoryCacheImageOutputStream(bytes)) {
                if (!ImageIO.write(rgb, "jpeg", out)) throw new IOException();
            }
            if (bytes.size() > 256 * 1024) throw new BizException("请降低缩略图尺寸");
            return bytes.toByteArray();
        } catch (IOException | IllegalArgumentException ex) {
            throw new BizException("缩略图格式不正确");
        } finally {
            reader.dispose();
        }
    }

    String save(InputStreamSource file, long expectedSize, String type, String ext) {
        String key = UUID.randomUUID().toString();
        try {
            Path path = root().resolve(key);
            // Never expose a partial file. The UUID is reachable only after the message transaction commits.
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCompletion(int status) {
                    if (status != STATUS_COMMITTED) {
                        try {
                            Files.deleteIfExists(path);
                        } catch (IOException e) {
                            log.error("私信附件回滚清理失败");
                        }
                    }
                }
            });
            try (InputStream in = file.getInputStream()) {
                Files.copy(in, path);
            }
            if (Files.size(path) != expectedSize) {
                throw new IOException("Incomplete transfer");
            }
            validate(path, type, ext);
        } catch (IOException e) {
            throw new BizException("附件保存失败，请重试");
        }
        return key;
    }

    void removeAfterCommit(String key) {
        if (key == null || !key.matches("[a-f0-9-]{36}")) throw new BizException("无效表情");
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                try {
                    Files.deleteIfExists(root().resolve(key));
                } catch (IOException ex) {
                    log.error("私有表情文件清理失败");
                }
            }
        });
    }

    FileSystemResource open(PrivateMessage message) {
        return open(message.getAttachmentKey(), message.getAttachmentType(), message.getAttachmentSize());
    }

    FileSystemResource open(String key, String type, Long size) {
        if (key == null || !key.matches("[a-f0-9-]{36}") || type == null || size == null || !TYPES.containsValue(type)) {
            return null;
        }
        try {
            Path path = root().resolve(key);
            return Files.isRegularFile(path, LinkOption.NOFOLLOW_LINKS) && Files.size(path) == size
                    ? new FileSystemResource(path) : null;
        } catch (IOException e) {
            return null;
        }
    }

    private Path root() throws IOException {
        if (directory == null) {
            throw new IOException("Private message storage not configured");
        }
        Path root = Files.createDirectories(directory).toRealPath();
        Path uploads = Path.of("upload").toAbsolutePath();
        if (root.startsWith(Files.exists(uploads) ? uploads.toRealPath() : uploads)) {
            throw new IOException("Public directory not allowed");
        }
        return root;
    }

    // The recorder emits canonical PCM with no extra RIFF chunks. Compare all 44 bytes.
    private static boolean validVoice(Path path) throws IOException {
        int size = Math.toIntExact(Files.size(path));
        byte[] expected = ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN)
                .put("RIFF".getBytes(StandardCharsets.US_ASCII)).putInt(size - 8)
                .put("WAVEfmt ".getBytes(StandardCharsets.US_ASCII)).putInt(16)
                .putShort((short) 1).putShort((short) 1).putInt(16_000).putInt(32_000)
                .putShort((short) 2).putShort((short) 16)
                .put("data".getBytes(StandardCharsets.US_ASCII)).putInt(size - 44).array();
        try (var in = Files.newInputStream(path)) {
            return Arrays.equals(expected, in.readNBytes(44));
        }
    }

    private static void validate(Path path, String type, String ext) {
        try {
            if (type.startsWith("video/")) {
                if (PrivateVideo.valid(path, ext)) return;
                throw new BizException("视频格式不正确或缺少视频轨道");
            }
            if ("audio/wav".equals(type)) {
                if (validVoice(path)) return;
                throw new BizException("语音格式不正确，请重新录制");
            } else if (type.startsWith("image/")) {
                try (var raw = Files.newInputStream(path); var in = new MemoryCacheImageInputStream(raw)) {
                    var readers = ImageIO.getImageReaders(in);
                    if (readers.hasNext()) {
                        var reader = readers.next();
                        try {
                            reader.setInput(in);
                            if (type.equalsIgnoreCase("image/" + reader.getFormatName())
                                    && (long) reader.getWidth(0) * reader.getHeight(0) <= 25_000_000) {
                                var params = reader.getDefaultReadParam();
                                params.setSourceSubsampling(8, 8, 0, 0);
                                if (reader.read(0, params) != null) {
                                    return;
                                }
                            }
                        } finally {
                            reader.dispose();
                        }
                    }
                }
            } else if (type.startsWith(OFFICE) || "zip".equals(ext)) {
                if (PrivateArchive.valid(path, ext)) {
                    return;
                }
            } else if ("application/pdf".equals(type)) {
                String pdf = Files.readString(path, StandardCharsets.ISO_8859_1);
                if (pdf.startsWith("%PDF-") && pdf.stripTrailing().endsWith("%%EOF")
                        && !ACTIVE_PDF.matcher(pdf).find()) {
                    return;
                }
            } else {
                String text = Files.readString(path, StandardCharsets.UTF_8);
                if (text.indexOf('\0') < 0 && !text.stripLeading().startsWith("MZ")
                        && !text.stripLeading().startsWith("#!")
                        && !Pattern.compile("(?i)<\\s*(?:!doctype|html|script|iframe|svg|object|embed)\\b").matcher(text).find()) {
                    return;
                }
            }
        } catch (IOException | IllegalArgumentException ignored) {
            // Invalid content is a client error. Never return filesystem paths.
        }
        throw new BizException("文件内容不符合格式或包含不支持的活动内容");
    }
}
