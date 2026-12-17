package com.skatehub.pojo.message;

import com.fasterxml.jackson.databind.annotation.JsonSerialize;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

public final class PrivateHistoryView {
    private PrivateHistoryView() {}

    public record SearchRequest(String keyword, String kind, Long beforeMessageId) {}
    public record Hit(Long messageId, boolean mine, String messageType, String preview,
                      @JsonSerialize(using = PrivateMessageTime.class) LocalDateTime createTime) {}
    public record Results(List<Hit> list, Long nextBeforeMessageId) {}
    public record Spark(int days, String todayState, LocalDate throughDate, boolean capped) {}
}
