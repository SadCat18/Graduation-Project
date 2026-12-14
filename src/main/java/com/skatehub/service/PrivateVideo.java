package com.skatehub.service;

import java.io.BufferedInputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

// Bounded container inspection only. Skip media payloads without decoding or buffering them.
final class PrivateVideo {
    private final DataInputStream in;
    private long pos;
    private int budget = 100_000;

    private PrivateVideo(DataInputStream in) {
        this.in = in;
    }

    static boolean valid(Path path, String ext) {
        try (var input = new DataInputStream(new BufferedInputStream(Files.newInputStream(path)))) {
            var video = new PrivateVideo(input);
            long end = Files.size(path);
            return "webm".equals(ext) ? video.webm(end) : video.iso(end, "mov".equals(ext));
        } catch (IOException malformed) {
            return false;
        }
    }

    private long read(int bytes, long end) throws IOException {
        if (bytes < 1 || bytes > 8 || bytes > end - pos) throw new IOException();
        long value = 0;
        for (int i = 0; i < bytes; i++) value = (value << 8) | in.readUnsignedByte();
        pos += bytes;
        return value;
    }

    private void advance(long end) throws IOException {
        if (end < pos) throw new IOException();
        in.skipNBytes(end - pos);
        pos = end;
    }

    private String ascii(int bytes, long end) throws IOException {
        if (bytes < 1 || bytes > 32 || bytes > end - pos) throw new IOException();
        byte[] data = new byte[bytes];
        in.readFully(data);
        pos += bytes;
        return new String(data, java.nio.charset.StandardCharsets.US_ASCII);
    }

    private record Box(String type, long end) {}

    private Box box(long end) throws IOException {
        if (--budget < 0) throw new IOException();
        long start = pos;
        long size = read(4, end);
        String type = ascii(4, end);
        if (size == 1) size = read(8, end);
        else if (size == 0) size = end - start;
        if (size < pos - start || size > end - start) throw new IOException();
        return new Box(type, start + size);
    }

    private boolean iso(long end, boolean mov) throws IOException {
        Box header = box(end);
        if (!header.type.equals("ftyp") || header.end - pos < 8 || (header.end - pos) % 4 != 0) return false;
        String brand = ascii(4, header.end);
        if (mov ? !brand.equals("qt  ") : !brand.matches("isom|iso[2-9]|mp4[12]|M4V |avc1|dash|MSNV|cmfc")) return false;
        advance(header.end);
        boolean data = false, video = false;
        while (pos < end) {
            Box b = box(end);
            if (b.type.equals("mdat") && b.end > pos) data = true;
            if (b.type.equals("moov")) video |= videoBox(b);
            advance(b.end);
        }
        return data && video;
    }

    // Follow only moov/trak/mdia/minf/stbl/stsd. Handler and sample must share one mdia.
    private boolean videoBox(Box parent) throws IOException {
        if (parent.type.equals("stsd")) {
            read(4, parent.end);
            if (read(4, parent.end) == 0) return false;
            Box sample = box(parent.end);
            if (sample.end - pos < 78 || !sample.type.matches("avc[13]|hvc1|hev1|av01|vp0[89]|mp4v|dvhe|dvh1|jpeg|ap4[1h]|apc[nohs]")) {
                return false;
            }
            advance(pos + 24);
            return read(2, sample.end) > 0 && read(2, sample.end) > 0;
        }
        String child = switch (parent.type) {
            case "moov" -> "trak";
            case "trak" -> "mdia";
            case "mdia" -> "minf";
            case "minf" -> "stbl";
            case "stbl" -> "stsd";
            default -> throw new IOException();
        };
        boolean handler = !parent.type.equals("mdia"), sample = false;
        while (pos < parent.end) {
            Box b = box(parent.end);
            if (b.type.equals(child)) sample |= videoBox(b);
            if (parent.type.equals("mdia") && b.type.equals("hdlr")) {
                read(8, b.end);
                handler = ascii(4, b.end).equals("vide");
            }
            advance(b.end);
        }
        return handler && sample;
    }

    // EBML IDs retain the length marker. Sizes remove it; all ones denotes unknown length.
    private long vint(long end, boolean id) throws IOException {
        int first = (int) read(1, end);
        int width = Integer.numberOfLeadingZeros(first) - 23;
        if (width > (id ? 4 : 8)) throw new IOException();
        long value = id ? first : first & (255 >> width);
        for (int i = 1; i < width; i++) value = (value << 8) | read(1, end);
        return !id && value == (1L << (7 * width)) - 1 ? -1 : value;
    }

    private record Element(int id, long end) {}

    private Element element(long end) throws IOException {
        if (--budget < 0) throw new IOException();
        int id = (int) vint(end, true);
        long size = vint(end, false);
        if (size == -1 && (id == 0x18538067 || id == 0x1f43b675)) size = end - pos;
        if (size < 0 || size > end - pos) throw new IOException();
        return new Element(id, pos + size);
    }

    private boolean webm(long end) throws IOException {
        Element header = element(end);
        if (header.id != 0x1a45dfa3) return false;
        boolean webm = false;
        while (pos < header.end) {
            Element e = element(header.end);
            if (e.id == 0x4282) webm = ascii((int) (e.end - pos), e.end).equals("webm");
            advance(e.end);
        }
        Element segment = element(end);
        if (!webm || segment.id != 0x18538067 || segment.end != end) return false;
        long video = 0;
        boolean data = false;
        while (pos < end) {
            Element e = element(end);
            if (e.id == 0x1654ae6b) { // Tracks
                while (pos < e.end) {
                    Element t = element(e.end);
                    if (t.id == 0xae && video == 0) video = videoTrack(t.end);
                    advance(t.end);
                }
            } else if (e.id == 0x1f43b675 && video > 0) {
                data |= videoBlocks(e.end, video, false);
            }
            advance(e.end);
        }
        return data;
    }

    private long videoTrack(long end) throws IOException {
        long number = 0, type = 0, width = 0, height = 0;
        boolean codec = false;
        while (pos < end) {
            Element e = element(end);
            int length = (int) (e.end - pos);
            switch (e.id) {
                case 0xd7 -> number = read(length, e.end);
                case 0x83 -> type = read(length, e.end);
                case 0x86 -> codec = ascii(length, e.end).matches("V_VP[89]|V_AV1|V_MPEG4/ISO/AVC");
                case 0xe0 -> {
                    while (pos < e.end) {
                        Element d = element(e.end);
                        if (d.id == 0xb0) width = read((int) (d.end - pos), d.end);
                        if (d.id == 0xba) height = read((int) (d.end - pos), d.end);
                        advance(d.end);
                    }
                }
            }
            advance(e.end);
        }
        return type == 1 && codec && width > 0 && height > 0 ? number : 0;
    }

    private boolean videoBlocks(long end, long track, boolean group) throws IOException {
        boolean found = false;
        while (pos < end) {
            Element e = element(end);
            if (e.id == (group ? 0xa1 : 0xa3)) found |= vint(e.end, false) == track && e.end - pos > 3;
            if (!group && e.id == 0xa0) found |= videoBlocks(e.end, track, true);
            advance(e.end);
        }
        return found;
    }
}
