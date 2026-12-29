package com.skatehub.service;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.zip.CRC32;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipInputStream;

// Stream entries, never extract them. Only an Office package may sit inside a user ZIP.
final class PrivateArchive {
    private static final Map<String, String> MAIN = Map.of(
            "docx", "word/document.xml", "xlsx", "xl/workbook.xml", "pptx", "ppt/presentation.xml");
    private static final Map<String, String> TYPES = Map.of(
            "docx", "wordprocessingml.document.main+xml", "xlsx", "spreadsheetml.sheet.main+xml",
            "pptx", "presentationml.presentation.main+xml");
    private static final Charset LEGACY_ZIP = Charset.forName("GBK");
    private int remaining = 64 * 1024 * 1024;
    private int entries = 1024;

    static boolean valid(Path file, String ext) throws IOException {
        return new PrivateArchive().checkFile(file, ext, false);
    }

    private boolean checkFile(Path file, String ext, boolean nested) throws IOException {
        try (var central = new ZipFile(file.toFile(), LEGACY_ZIP); var in = Files.newInputStream(file)) {
            if (central.size() > 1024) {
                return false;
            }
            return check(in, ext, central, nested);
        }
    }

    private boolean check(InputStream input, String ext, ZipFile central, boolean nested) throws IOException {
        boolean office = MAIN.containsKey(ext);
        boolean main = false, type = false, rels = false, hasFiles = false;
        var lfhChecksums = new HashMap<String, long[]>();
        byte[] buffer = new byte[8192];
        // First pass: verify LFH stream names, sizes, and CRCs match the Central Directory to defeat dual-view ZIPs.
        try (var zip = new ZipInputStream(input, LEGACY_ZIP)) {
            int lfhRemaining = remaining;
            int lfhEntries = entries;
            for (var entry = zip.getNextEntry(); entry != null; entry = zip.getNextEntry()) {
                if (--lfhEntries < 0) return false;
                String rawName = entry.getName();
                ZipEntry cd = central.getEntry(rawName);
                if (cd == null || cd.isDirectory() != entry.isDirectory()) return false;
                CRC32 crc = new CRC32();
                long size = 0;
                for (int n; (n = zip.read(buffer)) != -1;) {
                    if ((lfhRemaining -= n) < 0) return false;
                    crc.update(buffer, 0, n);
                    size += n;
                }
                if (entry.isDirectory() && size > 0) return false;
                if (lfhChecksums.putIfAbsent(rawName, new long[]{size, crc.getValue()}) != null) return false;
            }
        }
        if (lfhChecksums.size() != central.size()) return false;

        // Second pass: validate every entry directly from Central Directory streams (the authoritative ZipFile view).
        var names = new HashSet<String>();
        var enumeration = central.entries();
        while (enumeration.hasMoreElements()) {
            ZipEntry entry = enumeration.nextElement();
            String rawName = entry.getName();
            String name = rawName.toLowerCase(Locale.ROOT);
            if (office && entry.isDirectory()) {
                name = name.replace('\\', '/');
                if (name.contains("//") || ("/" + name).contains("/./")) return false;
            }
            if (--entries < 0 || !safeName(name) || !names.add(name)) {
                return false;
            }
            long[] expected = lfhChecksums.get(rawName);
            if (expected == null) return false;
            String suffix = name.substring(name.lastIndexOf('.') + 1);
            if (entry.isDirectory()) {
                continue;
            }
            hasFiles = true;
            try (InputStream stream = central.getInputStream(entry)) {
                if (!office && !nested && MAIN.containsKey(suffix)) {
                    byte[] data = stream.readNBytes(Math.min(remaining, 20 * 1024 * 1024) + 1);
                    remaining -= data.length;
                    if (data.length > 20 * 1024 * 1024 || remaining < 0 || stream.read() != -1) {
                        return false;
                    }
                    CRC32 crc = new CRC32();
                    crc.update(data);
                    if (data.length != expected[0] || crc.getValue() != expected[1]) return false;
                    Path tempOffice = Files.createTempFile("skatehub-office-", "." + suffix);
                    try {
                        Files.write(tempOffice, data);
                        if (!checkFile(tempOffice, suffix, true)) {
                            return false;
                        }
                    } finally {
                        Files.deleteIfExists(tempOffice);
                    }
                    continue;
                }
                int prefixLength = name.equals("[content_types].xml") ? 131072 : 512;
                byte[] head = stream.readNBytes(prefixLength);
                remaining -= head.length;
                if (remaining < 0) return false;
                CRC32 crc = new CRC32();
                crc.update(head);
                long size = head.length;
                String prefix = new String(head, StandardCharsets.ISO_8859_1);
                if (prefix.startsWith("MZ") || prefix.startsWith("#!") || prefix.startsWith("PK\003\004")) return false;
                if (office) {
                    boolean printer = name.matches("(?:ppt|word|xl)/printersettings/printersettings[0-9]+\\.bin");
                    if (!printer && !suffix.matches("xml|rels|png|jpe?g|gif|bmp|emf|wmf|tiff?|odttf|fntdata|vml")) {
                        return false;
                    }
                    if (name.contains("/activex/") || name.contains("/embeddings/") || name.contains("vbaproject")) {
                        return false;
                    }
                    main |= name.equals(MAIN.get(ext)) && head.length > 0;
                    rels |= name.equals("_rels/.rels") && head.length > 0;
                    if (name.equals("[content_types].xml")) {
                        String types = prefix.toLowerCase(Locale.ROOT);
                        type = types.contains(TYPES.get(ext)) && !types.contains("macroenabled")
                                && !types.contains("template.main") && !types.contains("vba");
                        if (stream.read() != -1) return false;
                    }
                } else if (!name.contains(".") || !supported(suffix, prefix)) {
                    return false;
                }
                for (int n; (n = stream.read(buffer)) != -1;) {
                    if ((remaining -= n) < 0) return false;
                    crc.update(buffer, 0, n);
                    size += n;
                }
                if (size != expected[0] || crc.getValue() != expected[1]) return false;
            }
        }
        return hasFiles && (!office || main && type && rels);
    }

    private static boolean safeName(String name) {
        return !name.startsWith("/") && !name.contains("\\") && !name.contains(":")
                && !("/" + name + "/").contains("/../") && !name.matches("(?s).*[\\p{Cc}\\p{Cf}].*");
    }

    private static boolean supported(String ext, String head) {
        return switch (ext) {
            case "png" -> head.startsWith("\u0089PNG\r\n\032\n");
            case "jpeg", "jpg" -> head.startsWith("\u00ff\u00d8\u00ff");
            case "pdf" -> head.startsWith("%PDF-");
            case "txt", "md", "csv" -> head.indexOf('\0') < 0
                    && !head.stripLeading().toLowerCase(Locale.ROOT).matches("(?s)<(?:!doctype|html|script|svg).*");
            default -> false;
        };
    }
}
