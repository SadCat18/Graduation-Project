package com.skatehub.pojo.message;

import com.fasterxml.jackson.databind.annotation.JsonSerialize;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

public final class PrivateMessageUpgradeDtos {
    private PrivateMessageUpgradeDtos() {}

    public record ConversationPrefRequest(
            Boolean pinned,
            Boolean muted,
            Boolean manualUnread,
            Boolean hidden,
            String remarkName,
            String groupTag
    ) {}

    public record ReactionRequest(String emoji) {}

    public record ReactionSummary(String emoji, int count, boolean mine) {}

    public record CardActionRequest(String action) {}

    public record StickerUpdateRequest(Boolean pinToTop, String label) {}

    public record QuickReplyRequest(String shortcut, String content) {}

    public record QuickReplyView(Long replyId, String shortcut, String content, int sortOrder) {}

    public record UserSettingRequest(
            String allowStrangerMode,
            String nudgeSuffix,
            Boolean desktopNotify,
            Boolean inAppBanner,
            Boolean soundEnabled,
            String chatTheme
    ) {}

    public record UserSettingView(
            String allowStrangerMode,
            String nudgeSuffix,
            boolean desktopNotify,
            boolean inAppBanner,
            boolean soundEnabled,
            String chatTheme
    ) {}

    public record BlockItem(
            Long userId,
            String username,
            String avatar,
            @JsonSerialize(using = PrivateMessageTime.class) LocalDateTime createTime
    ) {}

    public record ReportMessageRequest(String reason, String detail) {}

    public record ContactItem(
            Long userId,
            String username,
            String avatar,
            String skateStyle,
            boolean mutual
    ) {}

    public record ProfileCardView(
            Long userId,
            String role,
            String username,
            String avatar,
            String skateStyle,
            String bio,
            Integer level,
            boolean mutualFollow,
            boolean following,
            boolean blockedByMe,
            String remarkName,
            String groupTag,
            List<Map<String, Object>> sharedActivities,
            List<Map<String, Object>> recentPlaces
    ) {}

    public record StarredMessageItem(
            Long starId,
            Long conversationId,
            Long messageId,
            String messageType,
            String content,
            Map<String, Object> payload,
            String senderName,
            @JsonSerialize(using = PrivateMessageTime.class) LocalDateTime messageTime,
            @JsonSerialize(using = PrivateMessageTime.class) LocalDateTime starredTime
    ) {}

    public record MessageSearchPage(
            int page,
            int size,
            long total,
            List<PrivateMessageView> list
    ) {}

    public record SparkDayCell(
            String date,
            String weekday,
            boolean lit,
            boolean mine,
            boolean theirs,
            boolean today
    ) {}

    public record SparkDetailView(
            int days,
            String todayState,
            String throughDate,
            boolean capped,
            String tier,
            String tierName,
            String tierIcon,
            String tierColor,
            int nextMilestoneDays,
            int daysToNextMilestone,
            int progressPercent,
            int longestStreak,
            int totalActiveDays,
            int hoursRemainingToday,
            List<SparkDayCell> last7Days,
            List<String> quickIgnitePrompts
    ) {}
}
