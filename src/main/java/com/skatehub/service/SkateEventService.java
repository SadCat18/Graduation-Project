package com.skatehub.service;

import com.skatehub.dao.EventSignupRepository;
import com.skatehub.dao.SkateEventRepository;
import com.skatehub.pojo.skate.EventSignup;
import com.skatehub.pojo.skate.SkateEvent;
import com.skatehub.util.BizException;
import com.skatehub.util.CurrentUser;
import com.skatehub.util.InputValidator;
import com.skatehub.util.PageResult;
import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Predicate;
import jakarta.persistence.criteria.Root;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

@Service
@RequiredArgsConstructor
public class SkateEventService {

    private static final int SIGNUP_EXP = 5;
    private static final int CHECKIN_EXP = 20;
    private static final String NOT_STARTED = "NOT_STARTED";
    private static final String SIGNUP_OPEN = "SIGNUP_OPEN";
    private static final String SIGNUP_CLOSED = "SIGNUP_CLOSED";
    private static final String ONGOING = "ONGOING";
    private static final String ENDED = "ENDED";

    private final SkateEventRepository eventRepository;
    private final EventSignupRepository signupRepository;
    private final UserGrowthService userGrowthService;

    public PageResult<Map<String, Object>> list(Integer page, Integer size, Long userId, String city, String eventType, String status) {
        int currentPage = InputValidator.page(page);
        int currentSize = InputValidator.size(size);
        LocalDateTime now = LocalDateTime.now();
        var eventPage = eventRepository.findAll((root, query, builder) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (StringUtils.hasText(city)) {
                predicates.add(builder.like(builder.lower(root.get("city")), InputValidator.likeKeyword(city, 50, "城市"), '\\'));
            }
            if (StringUtils.hasText(eventType)) {
                predicates.add(builder.equal(root.get("eventType"), eventType.trim()));
            }
            if (StringUtils.hasText(status)) {
                predicates.add(builder.equal(effectiveStatusExpression(root, builder, now), status.trim()));
            }
            return predicates.isEmpty() ? builder.conjunction() : builder.and(predicates.toArray(new Predicate[0]));
        }, PageRequest.of(currentPage - 1, currentSize, Sort.by(Sort.Direction.ASC, "startTime", "eventId")));
        return new PageResult<>(eventPage.getTotalElements(), eventPage.getContent().stream().map(event -> toEventVO(event, userId, now)).toList());
    }

    public Map<String, Object> detail(Long eventId, Long userId) {
        return toEventVO(getEvent(eventId), userId, LocalDateTime.now());
    }

    @Transactional
    public Map<String, Object> signup(CurrentUser currentUser, Long eventId) {
        Long userId = requireUserId(currentUser);
        InputValidator.positiveId(eventId, "赛事ID");
        SkateEvent event = eventRepository.findByEventIdAndStatus(eventId, SIGNUP_OPEN)
                .orElseThrow(() -> new BizException("赛事当前不可报名"));
        LocalDateTime now = LocalDateTime.now();
        if (event.getSignupStartTime() != null && now.isBefore(event.getSignupStartTime())) {
            throw new BizException("赛事报名尚未开始");
        }
        if (event.getSignupEndTime() != null && now.isAfter(event.getSignupEndTime())) {
            throw new BizException("赛事报名已截止");
        }
        if (!SIGNUP_OPEN.equals(effectiveStatus(event, now))) {
            throw new BizException("赛事已开始或结束，无法报名");
        }
        long signedCount = signupRepository.countByEventIdAndSignupStatus(eventId, "SIGNED");
        if (event.getMaxParticipants() != null && signedCount >= event.getMaxParticipants()) {
            throw new BizException("赛事报名人数已满");
        }

        EventSignup signup = signupRepository.findByEventIdAndUserId(eventId, userId).orElse(null);
        if (signup != null && ("SIGNED".equals(signup.getSignupStatus()) || "ATTENDED".equals(signup.getSignupStatus()))) {
            throw new BizException("已报名该赛事，请勿重复报名");
        }
        if (signup == null) {
            signup = new EventSignup();
            signup.setEventId(eventId);
            signup.setUserId(userId);
        }
        signup.setSignupStatus("SIGNED");
        signup.setCancelTime(null);
        signupRepository.save(signup);

        int totalExp = userGrowthService.grantExp(userId, "SKATE_EVENT_SIGNUP", "SKATE_EVENT", eventId, SIGNUP_EXP);
        Map<String, Object> result = new HashMap<>();
        result.put("signupStatus", "SIGNED");
        result.put("expAwarded", totalExp > 0 ? SIGNUP_EXP : 0);
        result.put("totalExp", totalExp);
        return result;
    }

    @Transactional
    public void cancel(CurrentUser currentUser, Long eventId) {
        Long userId = requireUserId(currentUser);
        SkateEvent event = getEvent(eventId);
        if (!canCancel(effectiveStatus(event, LocalDateTime.now()))) {
            throw new BizException("赛事已开始或结束，无法取消报名");
        }
        EventSignup signup = signupRepository.findByEventIdAndUserId(eventId, userId)
                .orElseThrow(() -> new BizException("报名记录不存在"));
        if (!"SIGNED".equals(signup.getSignupStatus())) {
            throw new BizException("当前报名状态不可取消");
        }
        signup.setSignupStatus("CANCELED");
        signup.setCancelTime(LocalDateTime.now());
        signupRepository.save(signup);
    }

    @Transactional
    public Map<String, Object> checkin(CurrentUser currentUser, Long eventId) {
        Long userId = requireUserId(currentUser);
        SkateEvent event = getEvent(eventId);
        EventSignup signup = signupRepository.findByEventIdAndUserId(eventId, userId)
                .orElseThrow(() -> new BizException("请先报名赛事"));
        if (!"SIGNED".equals(signup.getSignupStatus()) && !"ATTENDED".equals(signup.getSignupStatus())) {
            throw new BizException("当前报名状态不可签到");
        }
        if ("ATTENDED".equals(signup.getSignupStatus())) {
            Map<String, Object> duplicate = new HashMap<>();
            duplicate.put("signupStatus", "ATTENDED");
            duplicate.put("expAwarded", 0);
            return duplicate;
        }
        LocalDateTime now = LocalDateTime.now();
        if (ENDED.equals(effectiveStatus(event, now))) {
            throw new BizException("赛事已结束，无法签到");
        }
        signup.setSignupStatus("ATTENDED");
        signup.setCheckinTime(now);
        signupRepository.save(signup);
        int totalExp = userGrowthService.grantExp(userId, "SKATE_EVENT_CHECKIN", "SKATE_EVENT", eventId, CHECKIN_EXP);
        Map<String, Object> result = new HashMap<>();
        result.put("signupStatus", "ATTENDED");
        result.put("expAwarded", totalExp > 0 ? CHECKIN_EXP : 0);
        result.put("totalExp", totalExp);
        return result;
    }

    public List<Map<String, Object>> myEvents(CurrentUser currentUser) {
        Long userId = requireUserId(currentUser);
        LocalDateTime now = LocalDateTime.now();
        return signupRepository.findByUserIdOrderBySignupTimeDesc(userId).stream()
                .map(signup -> {
                    SkateEvent event = eventRepository.findById(signup.getEventId()).orElse(null);
                    if (event == null) return null;
                    Map<String, Object> map = toEventVO(event, userId, now);
                    map.put("signup", signup);
                    return map;
                })
                .filter(item -> item != null)
                .toList();
    }

    // Keep these query branches in the same order as the in-memory calculation.
    // Filtering in SQL is necessary so total and page boundaries describe the displayed phase.
    static Expression<String> effectiveStatusExpression(Root<SkateEvent> root, CriteriaBuilder builder, LocalDateTime now) {
        var raw = root.<String>get("status");
        return builder.<String>selectCase()
                .when(builder.or(builder.isNull(raw), builder.not(raw.in(NOT_STARTED, SIGNUP_OPEN, SIGNUP_CLOSED, ONGOING, ENDED))), raw)
                .when(builder.or(builder.equal(raw, ENDED), builder.lessThanOrEqualTo(root.<LocalDateTime>get("endTime"), now)), ENDED)
                .when(builder.or(builder.equal(raw, ONGOING), builder.lessThanOrEqualTo(root.<LocalDateTime>get("startTime"), now)), ONGOING)
                .when(builder.and(builder.equal(raw, SIGNUP_OPEN),
                        builder.lessThan(root.<LocalDateTime>get("signupEndTime"), now)), SIGNUP_CLOSED)
                .when(builder.and(builder.equal(raw, SIGNUP_OPEN),
                        builder.greaterThan(root.<LocalDateTime>get("signupStartTime"), now)), NOT_STARTED)
                .otherwise(raw);
    }

    static String effectiveStatus(SkateEvent event, LocalDateTime now) {
        String raw = event.getStatus();
        if (raw == null || !List.of(NOT_STARTED, SIGNUP_OPEN, SIGNUP_CLOSED, ONGOING, ENDED).contains(raw)) return raw;
        if (ENDED.equals(raw) || (event.getEndTime() != null && !now.isBefore(event.getEndTime()))) return ENDED;
        if (ONGOING.equals(raw) || (event.getStartTime() != null && !now.isBefore(event.getStartTime()))) return ONGOING;
        if (SIGNUP_OPEN.equals(raw)) {
            if (event.getSignupEndTime() != null && now.isAfter(event.getSignupEndTime())) return SIGNUP_CLOSED;
            if (event.getSignupStartTime() != null && now.isBefore(event.getSignupStartTime())) return NOT_STARTED;
        }
        return raw;
    }

    private static boolean canCancel(String status) {
        return !ONGOING.equals(status) && !ENDED.equals(status);
    }

    private Map<String, Object> toEventVO(SkateEvent event, Long userId, LocalDateTime now) {
        Map<String, Object> map = new HashMap<>();
        String status = effectiveStatus(event, now);
        long signedCount = signupRepository.countByEventIdAndSignupStatus(event.getEventId(), "SIGNED");
        String signupStatus = userId == null ? null : signupRepository.findByEventIdAndUserId(event.getEventId(), userId)
                .map(EventSignup::getSignupStatus).orElse(null);
        boolean signed = "SIGNED".equals(signupStatus);
        boolean attended = "ATTENDED".equals(signupStatus);
        map.put("event", event);
        map.put("effectiveStatus", status);
        map.put("signedCount", signedCount);
        map.put("canSignup", !signed && !attended && SIGNUP_OPEN.equals(status)
                && (event.getMaxParticipants() == null || signedCount < event.getMaxParticipants()));
        map.put("canCancel", signed && canCancel(status));
        map.put("canCheckin", signed && !ENDED.equals(status));
        if (userId != null) map.put("signupStatus", signupStatus);
        return map;
    }

    private SkateEvent getEvent(Long eventId) {
        InputValidator.positiveId(eventId, "赛事ID");
        return eventRepository.findById(eventId).orElseThrow(() -> new BizException("赛事不存在"));
    }

    private Long requireUserId(CurrentUser currentUser) {
        if (currentUser == null || currentUser.id() == null) {
            throw new BizException("用户未登录，请先认证");
        }
        return currentUser.id();
    }
}
