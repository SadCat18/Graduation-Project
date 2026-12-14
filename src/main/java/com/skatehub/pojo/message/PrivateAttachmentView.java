package com.skatehub.pojo.message;

import com.fasterxml.jackson.annotation.JsonInclude;

public record PrivateAttachmentView(String fileName, String contentType, long size) {
    @JsonInclude(JsonInclude.Include.NON_NULL)
    public Long getDurationMs() {
        // 16 kHz mono PCM16 has 32 bytes per millisecond after the WAV header.
        return "audio/wav".equals(contentType) ? (size - 44 + 31) / 32 : null;
    }
}
