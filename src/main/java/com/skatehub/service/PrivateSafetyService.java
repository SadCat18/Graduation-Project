package com.skatehub.service;

import com.skatehub.dao.*;
import com.skatehub.pojo.*;
import com.skatehub.pojo.message.PrivateMessageTime;
import com.skatehub.pojo.message.PrivateMessageUpgradeDtos.*;
import com.skatehub.util.BizException;
import com.skatehub.util.CurrentUser;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;

import static com.skatehub.service.PrivateMessageService.participantKey;

@Service
@RequiredArgsConstructor
public class PrivateSafetyService {

    private static final Set<String> STRANGER_MODES = Set.of("ALL", "LIMITED", "MUTUAL_ONLY");
    private static final Set<String> CHAT_THEMES = Set.of("clean", "street_grid", "night_deck");
    private static final int STRANGER_TEXT_LIMIT = 3;

    private final PrivateBlockRepository blockRepository;
    private final PrivateUserSettingRepository settingRepository;
    private final UserFollowRepository followRepository;
    private final PrivateMessageRepository messageRepository;
    private final UserRepository userRepository;
    private final ReportRecordRepository reportRecordRepository;

    public PrivateUserSetting getOrDefaultSetting(Long ownerKey) {
        return settingRepository.findById(ownerKey).orElseGet(() -> {
            PrivateUserSetting s = new PrivateUserSetting();
            s.setOwnerKey(ownerKey);
            return s;
        });
    }

    public UserSettingView getSetting(CurrentUser user) {
        return toView(getOrDefaultSetting(participantKey(user)));
    }

    @Transactional
    public UserSettingView updateSetting(CurrentUser user, UserSettingRequest req) {
        Long key = participantKey(user);
        PrivateUserSetting s = settingRepository.findById(key).orElseGet(() -> {
            PrivateUserSetting created = new PrivateUserSetting();
            created.setOwnerKey(key);
            return created;
        });
        if (req.allowStrangerMode() != null) {
            String mode = req.allowStrangerMode().trim().toUpperCase(Locale.ROOT);
            if (!STRANGER_MODES.contains(mode)) throw new BizException("陌生人私信策略无效");
            s.setAllowStrangerMode(mode);
        }
        if (req.nudgeSuffix() != null) {
            String suffix = req.nudgeSuffix().trim();
            if (suffix.isEmpty() || suffix.length() > 32) throw new BizException("拍一拍后缀需为 1 至 32 字符");
            s.setNudgeSuffix(suffix);
        }
        if (req.desktopNotify() != null) s.setDesktopNotify(req.desktopNotify());
        if (req.inAppBanner() != null) s.setInAppBanner(req.inAppBanner());
        if (req.soundEnabled() != null) s.setSoundEnabled(req.soundEnabled());
        if (req.chatTheme() != null) {
            String theme = req.chatTheme().trim().toLowerCase(Locale.ROOT);
            if (!CHAT_THEMES.contains(theme)) throw new BizException("不支持该聊天底纹");
            s.setChatTheme(theme);
        }
        return toView(settingRepository.save(s));
    }

    private UserSettingView toView(PrivateUserSetting s) {
        return new UserSettingView(
                s.getAllowStrangerMode(), s.getNudgeSuffix(),
                s.isDesktopNotify(), s.isInAppBanner(), s.isSoundEnabled(), s.getChatTheme());
    }

    @Transactional
    public void block(CurrentUser user, Long targetUserId) {
        Long ownerKey = participantKey(user);
        Long targetKey = resolveTargetKey(targetUserId);
        if (ownerKey.equals(targetKey)) throw new BizException("不能拉黑自己");
        if (targetKey < 0) throw new BizException("不能拉黑官方管理员");
        if (!blockRepository.existsByOwnerKeyAndTargetKey(ownerKey, targetKey)) {
            PrivateBlock b = new PrivateBlock();
            b.setOwnerKey(ownerKey);
            b.setTargetKey(targetKey);
            blockRepository.save(b);
        }
    }

    @Transactional
    public void unblock(CurrentUser user, Long targetUserId) {
        Long ownerKey = participantKey(user);
        Long targetKey = resolveTargetKey(targetUserId);
        blockRepository.deleteByOwnerKeyAndTargetKey(ownerKey, targetKey);
    }

    public List<BlockItem> listBlocks(CurrentUser user) {
        Long ownerKey = participantKey(user);
        List<PrivateBlock> rows = blockRepository.findByOwnerKeyOrderByCreateTimeDesc(ownerKey);
        List<Long> uids = rows.stream().map(PrivateBlock::getTargetKey).filter(k -> k > 0).distinct().toList();
        Map<Long, User> users = uids.isEmpty() ? Map.of()
                : userRepository.findAllById(uids).stream().collect(java.util.stream.Collectors.toMap(User::getUserId, u -> u));
        return rows.stream().map(r -> {
            User u = users.get(r.getTargetKey());
            return new BlockItem(Math.abs(r.getTargetKey()),
                    u == null ? "已注销用户" : u.getUsername(),
                    u == null ? null : u.getAvatar(),
                    r.getCreateTime());
        }).toList();
    }

    public boolean isBlockedByMe(Long ownerKey, Long otherKey) {
        return blockRepository.existsByOwnerKeyAndTargetKey(ownerKey, otherKey);
    }

    public boolean isBlockedEitherWay(Long a, Long b) {
        return blockRepository.existsByOwnerKeyAndTargetKey(a, b)
                || blockRepository.existsByOwnerKeyAndTargetKey(b, a);
    }

    public boolean isMutualFollow(Long keyA, Long keyB) {
        if (keyA <= 0 || keyB <= 0) return true;
        return followRepository.existsByFollowerIdAndFolloweeIdAndStatus(keyA, keyB, "1")
                && followRepository.existsByFollowerIdAndFolloweeIdAndStatus(keyB, keyA, "1");
    }

    /**
     * Enforces bidirectional block rules and stranger ice-breaker limits before sending.
     * Admins are exempt from stranger quotas. Once mutual follow OR target replies, quota is lifted.
     */
    public void assertCanSend(PrivateConversation conversation, Long senderKey, Long targetKey, boolean isAttachmentOrMedia) {
        if (blockRepository.existsByOwnerKeyAndTargetKey(senderKey, targetKey)) {
            throw new BizException("你已拉黑对方，请先解除拉黑后再发送");
        }
        if (blockRepository.existsByOwnerKeyAndTargetKey(targetKey, senderKey)) {
            throw new BizException("对方已拒收你的私信");
        }
        // Admin conversations are never subject to stranger limits
        if (senderKey < 0 || targetKey < 0) return;
        if (isMutualFollow(senderKey, targetKey)) return;

        // If target has already replied in this conversation, stranger limit is lifted
        long targetReplies = messageRepository.countByConversationIdAndSenderIdAndStatus(
                conversation.getConversationId(), targetKey, "NORMAL");
        if (targetReplies > 0) return;

        // Enforce stranger restriction using getOrDefaultSetting so missing rows consistently default to LIMITED.
        PrivateUserSetting targetSetting = getOrDefaultSetting(targetKey);
        String mode = targetSetting.getAllowStrangerMode();
        if ("MUTUAL_ONLY".equals(mode)) {
            throw new BizException("对方仅接收互关好友私信");
        }
        if ("LIMITED".equals(mode)) {
            if (isAttachmentOrMedia) {
                throw new BizException("对方回复前暂不支持向陌生人发送附件或图片");
            }
            long sent = messageRepository.countByConversationIdAndSenderIdAndStatus(
                    conversation.getConversationId(), senderKey, "NORMAL");
            if (sent >= STRANGER_TEXT_LIMIT) {
                throw new BizException("在对方回复前，最多发送 3 条破冰消息");
            }
        }
    }

    @Transactional
    public ReportRecord reportMessage(CurrentUser reporterMember, PrivateConversation conversation, PrivateMessage message, ReportMessageRequest req) {
        if (reporterMember == null || reporterMember.id() == null || reporterMember.id() <= 0) {
            throw new BizException("无法识别举报会员身份");
        }
        Long reporterUserId = reporterMember.id();
        String reason = req == null || req.reason() == null || req.reason().isBlank() ? "骚扰或违规私信" : req.reason().trim();
        if (reason.length() > 100) reason = reason.substring(0, 100);
        if (reportRecordRepository.existsByUserIdAndTargetTypeAndTargetId(reporterUserId, "PRIVATE_MESSAGE", message.getMessageId())) {
            throw new BizException("你已经举报过该条私信，请勿重复提交");
        }
        String excerpt = message.getContent() == null ? "" : message.getContent();
        if (excerpt.length() > 200) excerpt = excerpt.substring(0, 200) + "…";
        String extra = req != null && req.detail() != null && !req.detail().isBlank() ? req.detail().trim() : "";
        String snapshot = String.format("[会话#%d][消息#%d][类型:%s] %s%s",
                conversation.getConversationId(), message.getMessageId(), message.getMessageType(),
                excerpt, extra.isEmpty() ? "" : " | 补充说明: " + extra);
        if (snapshot.length() > 500) snapshot = snapshot.substring(0, 500);

        ReportRecord record = new ReportRecord();
        record.setUserId(reporterUserId);
        record.setTargetType("PRIVATE_MESSAGE");
        record.setTargetId(message.getMessageId());
        record.setReason(reason);
        record.setDetail(snapshot);
        record.setStatus("0");
        return reportRecordRepository.save(record);
    }

    private Long resolveTargetKey(Long targetUserId) {
        if (targetUserId == null || targetUserId <= 0) throw new BizException("目标用户不存在");
        return userRepository.findById(targetUserId)
                .map(u -> u.getManagedAdminId() == null ? u.getUserId() : -u.getManagedAdminId())
                .orElseThrow(() -> new BizException("目标用户不存在"));
    }
}
