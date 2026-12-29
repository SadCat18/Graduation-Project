package com.skatehub.service;

import com.skatehub.dao.ActivityRepository;
import com.skatehub.dao.ActivitySignRepository;
import com.skatehub.dao.UserRepository;
import com.skatehub.event.GrowthActionCompletedEvent;
import com.skatehub.pojo.Activity;
import com.skatehub.pojo.ActivitySign;
import com.skatehub.pojo.User;
import com.skatehub.pojo.activity.ActivityCreateRequest;
import com.skatehub.util.ActivityReviewStatus;
import com.skatehub.util.ActivitySignStatus;
import com.skatehub.util.ActivityStatus;
import com.skatehub.util.BizException;
import com.skatehub.util.CurrentUser;
import com.skatehub.util.InputValidator;
import com.skatehub.util.PageResult;
import jakarta.persistence.criteria.Predicate;
import lombok.RequiredArgsConstructor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class ActivityService {
    // ActivityCreateRequest accepts a China wall time (no offset), not the host JVM time zone.
    private static final ZoneId ACTIVITY_ZONE = ZoneId.of("Asia/Shanghai");

    private final ActivityRepository activityRepository;
    private final ActivitySignRepository activitySignRepository;
    private final UserRepository userRepository;
    private final MessageNotifyService messageNotifyService;
    private final UserGrowthService userGrowthService;
    private final ApplicationEventPublisher eventPublisher;

    public PageResult<Map<String, Object>> list(Integer page, Integer size, Long userId, String city, String district, String keyword, Boolean expired) {
        int currentPage = InputValidator.page(page);
        int currentSize = InputValidator.size(size);

        String cityLike = normalizeKeyword(city);
        String districtLike = normalizeKeyword(district);
        String keywordLike = normalizeKeyword(keyword);
        LocalDateTime now = LocalDateTime.now(ACTIVITY_ZONE);

        Page<Activity> activityPage = activityRepository.findAll((root, query, builder) -> {
            List<Predicate> predicates = new ArrayList<>();
            Predicate publicVisiblePredicate = builder.and(
                    builder.equal(root.get("reviewStatus"), ActivityReviewStatus.APPROVED),
                    builder.coalesce(root.get("activityStatus"), root.get("status"))
                            .in(ActivityStatus.SIGNUP_OPEN, ActivityStatus.FULL, ActivityStatus.ENDED)
            );
            predicates.add(publicVisiblePredicate);
            Predicate ended = builder.equal(
                    builder.coalesce(root.get("activityStatus"), root.get("status")), ActivityStatus.ENDED);
            predicates.add(Boolean.TRUE.equals(expired)
                    ? builder.or(ended, builder.lessThan(root.get("activityTime"), now))
                    : builder.and(builder.not(ended), builder.greaterThanOrEqualTo(root.get("activityTime"), now)));

            if (StringUtils.hasText(cityLike)) {
                predicates.add(builder.or(
                        builder.like(builder.lower(root.get("city")), cityLike, '\\'),
                        builder.like(builder.lower(root.get("place")), cityLike, '\\'),
                        builder.like(builder.lower(root.get("address")), cityLike, '\\')
                ));
            }
            if (StringUtils.hasText(districtLike)) {
                predicates.add(builder.like(builder.lower(root.get("district")), districtLike, '\\'));
            }
            if (StringUtils.hasText(keywordLike)) {
                predicates.add(builder.or(
                        builder.like(builder.lower(root.get("title")), keywordLike, '\\'),
                        builder.like(builder.lower(root.get("content")), keywordLike, '\\'),
                        builder.like(builder.lower(root.get("activityDesc")), keywordLike, '\\'),
                        builder.like(builder.lower(root.get("place")), keywordLike, '\\'),
                        builder.like(builder.lower(root.get("address")), keywordLike, '\\'),
                        builder.like(builder.lower(root.get("city")), keywordLike, '\\'),
                        builder.like(builder.lower(root.get("district")), keywordLike, '\\')
                ));
            }
            return builder.and(predicates.toArray(new Predicate[0]));
        }, PageRequest.of(currentPage - 1, currentSize, Sort.by(Sort.Direction.DESC, "createTime")));

        List<Map<String, Object>> list = activityPage.getContent().stream()
                .map(item -> toActivityVO(item, userId))
                .collect(Collectors.toList());
        return new PageResult<>(activityPage.getTotalElements(), list);
    }

    public Map<String, Object> publicDetail(Long activityId) {
        return publicDetail(activityId, null);
    }

    public Map<String, Object> publicDetail(Long activityId, Long userId) {
        InputValidator.positiveId(activityId, "活动ID");
        Activity activity = getActivity(activityId);
        if (!ActivityReviewStatus.APPROVED.equals(activity.getReviewStatus())) {
            throw new BizException("活动暂未公开");
        }
        String status = resolveActivityStatus(activity);
        if (ActivityStatus.CANCELED.equals(status) || ActivityStatus.PENDING_REVIEW.equals(status) || ActivityStatus.REVIEW_REJECTED.equals(status)) {
            throw new BizException("活动暂不可查看");
        }
        return toActivityVO(activity, userId);
    }

    public Activity create(CurrentUser currentUser, ActivityCreateRequest request) {
        Long currentUserId = requireCurrentUserId(currentUser);
        validateCreateRequest(request);
        Activity activity = new Activity();
        activity.setUserId(currentUserId);
        activity.setTitle(trimToNull(request.getTitle()));
        String activityDesc = trimToNull(request.getActivityDesc());
        activity.setContent(firstNonBlank(request.getContent(), activityDesc));
        activity.setActivityDesc(activityDesc);
        activity.setActivityType(trimToNull(request.getActivityType()));
        activity.setPlace(trimToNull(request.getPlace()));
        activity.setPlaceId(request.getPlaceId());
        activity.setAddress(trimToNull(request.getAddress()));
        activity.setCity(trimToNull(request.getCity()));
        activity.setDistrict(trimToNull(request.getDistrict()));
        activity.setLongitude(request.getLongitude());
        activity.setLatitude(request.getLatitude());
        activity.setActivityTime(request.getActivityTime());
        activity.setMaxNum(normalizeMaxNum(request.getMaxNum()));
        activity.setReviewStatus(ActivityReviewStatus.PENDING);
        activity.setActivityStatus(ActivityStatus.PENDING_REVIEW);
        activity.setStatus(ActivityStatus.PENDING_REVIEW);
        return activityRepository.save(activity);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Map<String, Object> sign(CurrentUser currentUser, Long activityId) {
        Long currentUserId = requireCurrentUserId(currentUser);
        Activity activity = lockActivity(activityId);
        if (isExpired(activity)) {
            throw new BizException("活动已过期，无法报名");
        }
        if (!acceptsChanges(activity)) {
            throw new BizException("该活动当前不可报名");
        }
        refreshActivityCapacityAndStatus(activity);
        if (ActivityStatus.FULL.equals(activity.getActivityStatus())) {
            throw new BizException("活动名额已满");
        }

        ActivitySign sign = activitySignRepository.findByActivityIdAndUserId(activityId, currentUserId).orElse(null);
        if (sign == null) {
            sign = new ActivitySign();
            sign.setActivityId(activityId);
            sign.setUserId(currentUserId);
        } else if (ActivitySignStatus.PENDING_CONFIRM.equals(sign.getSignStatus())
                || ActivitySignStatus.APPROVED.equals(sign.getSignStatus())) {
            throw new BizException("已提交报名，请勿重复操作");
        }
        sign.setSignStatus(ActivitySignStatus.PENDING_CONFIRM);
        resetAttendance(sign);
        activitySignRepository.save(sign);
        userGrowthService.grantExp(currentUserId, "ACTIVITY_SIGN", "ACTIVITY", activityId, 10);

        if (!activity.getUserId().equals(currentUserId)) {
            messageNotifyService.send(activity.getUserId(), "ACTIVITY", "你的活动有新报名：" + activity.getTitle(), "ACTIVITY", activity.getActivityId());
        }

        Map<String, Object> result = new HashMap<>();
        result.put("signNum", activity.getSignNum());
        result.put("message", "报名已提交，等待发起人确认");
        return result;
    }

    @Transactional
    public void checkin(CurrentUser currentUser, Long activityId) {
        Long currentUserId = requireCurrentUserId(currentUser);
        lockActivity(activityId);
        ActivitySign sign = activitySignRepository.findByActivityIdAndUserId(activityId, currentUserId)
                .orElseThrow(() -> new BizException("请先报名该活动后再签到"));
        if (!ActivitySignStatus.APPROVED.equals(sign.getSignStatus())) {
            throw new BizException("仅已通过报名可签到");
        }
        if ("1".equals(sign.getIsCheckin())) {
            throw new BizException("你已签到，请勿重复操作");
        }
        sign.setIsCheckin("1");
        activitySignRepository.save(sign);
        userGrowthService.grantExp(currentUserId, "ACTIVITY_CHECKIN", "ACTIVITY", activityId, 15);
        eventPublisher.publishEvent(new GrowthActionCompletedEvent(currentUserId, "ACTIVITY_CHECKIN"));
    }

    @Transactional
    public ActivitySign confirmArrival(CurrentUser currentUser, Long activityId) {
        Long currentUserId = requireCurrentUserId(currentUser);
        lockActivity(activityId);
        ActivitySign sign = activitySignRepository.findByActivityIdAndUserId(activityId, currentUserId)
                .orElseThrow(() -> new BizException("请先报名该活动"));
        if (!ActivitySignStatus.APPROVED.equals(sign.getSignStatus())) {
            throw new BizException("仅已通过报名的用户可确认到达");
        }
        sign.setArrivalConfirmed("1");
        sign.setArrivalConfirmTime(LocalDateTime.now());
        return activitySignRepository.save(sign);
    }

    @Transactional
    public ActivitySign confirmReturn(CurrentUser currentUser, Long activityId) {
        Long currentUserId = requireCurrentUserId(currentUser);
        lockActivity(activityId);
        ActivitySign sign = activitySignRepository.findByActivityIdAndUserId(activityId, currentUserId)
                .orElseThrow(() -> new BizException("请先报名该活动"));
        if (!ActivitySignStatus.APPROVED.equals(sign.getSignStatus())) {
            throw new BizException("仅已通过报名的用户可确认安全离开");
        }
        sign.setReturnConfirmed("1");
        sign.setReturnConfirmTime(LocalDateTime.now());
        return activitySignRepository.save(sign);
    }

    public List<ActivitySign> signs(CurrentUser currentUser, Long activityId) {
        Long currentUserId = requireCurrentUserId(currentUser);
        InputValidator.positiveId(activityId, "活动ID");
        Activity activity = getActivity(activityId);
        if (!activity.getUserId().equals(currentUserId)) {
            throw new BizException("无权查看报名信息");
        }
        return activitySignRepository.findByActivityId(activityId);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public ActivitySign updateSignStatus(CurrentUser currentUser, Long activityId, Long signId, String signStatus) {
        Long currentUserId = requireCurrentUserId(currentUser);
        InputValidator.positiveId(signId, "报名ID");
        Activity activity = lockActivity(activityId);
        if (!activity.getUserId().equals(currentUserId)) {
            throw new BizException("无权处理报名");
        }
        ActivitySign sign = activitySignRepository.findBySignIdAndActivityId(signId, activityId)
                .orElseThrow(() -> new BizException("报名记录不存在"));

        if (!acceptsChanges(activity) || isExpired(activity)) {
            throw new BizException("活动已关闭或已过期，无法处理报名");
        }
        boolean approving = ActivitySignStatus.APPROVED.equals(signStatus);
        if (!approving && !ActivitySignStatus.REJECTED.equals(signStatus) && !ActivitySignStatus.CANCELED.equals(signStatus)) {
            throw new BizException("报名状态不合法");
        }
        if (signStatus.equals(sign.getSignStatus())) {
            refreshActivityCapacityAndStatus(activity);
            return sign;
        }
        if (!ActivitySignStatus.PENDING_CONFIRM.equals(sign.getSignStatus())
                && !ActivitySignStatus.APPROVED.equals(sign.getSignStatus())) {
            throw new BizException("当前报名已失效，请重新报名");
        }
        if (approving && activity.getMaxNum() != null && approvedCount(activity) >= activity.getMaxNum()) {
            throw new BizException("活动名额已满，无法继续通过");
        }

        sign.setSignStatus(signStatus);
        if (!approving) resetAttendance(sign);
        ActivitySign saved = activitySignRepository.save(sign);
        refreshActivityCapacityAndStatus(activity);
        if (!sign.getUserId().equals(currentUserId)) {
            String actionText = approving ? "已通过" : "未通过";
            messageNotifyService.send(sign.getUserId(), "ACTIVITY", "你报名的活动" + actionText + "：" + activity.getTitle(), "ACTIVITY", activity.getActivityId());
        }
        return saved;
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Activity closeSignup(CurrentUser currentUser, Long activityId) {
        Long currentUserId = requireCurrentUserId(currentUser);
        Activity activity = lockActivity(activityId);
        if (!activity.getUserId().equals(currentUserId)) {
            throw new BizException("无权关闭报名");
        }
        if (!ActivityReviewStatus.APPROVED.equals(activity.getReviewStatus())) {
            throw new BizException("仅审核通过活动可关闭报名");
        }
        if (ActivityStatus.CANCELED.equals(resolveActivityStatus(activity))) {
            throw new BizException("活动已取消");
        }
        activity.setSignNum(approvedCount(activity));
        activity.setActivityStatus(ActivityStatus.ENDED);
        activity.setStatus(ActivityStatus.ENDED);
        return activityRepository.save(activity);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void cancelMySign(CurrentUser currentUser, Long activityId) {
        Long currentUserId = requireCurrentUserId(currentUser);
        Activity activity = lockActivity(activityId);
        if (!acceptsChanges(activity) || isExpired(activity)) {
            throw new BizException("活动已取消或已结束，无法退出报名");
        }
        ActivitySign sign = activitySignRepository.findByActivityIdAndUserId(activityId, currentUserId)
                .orElseThrow(() -> new BizException("报名记录不存在"));
        if (!(ActivitySignStatus.PENDING_CONFIRM.equals(sign.getSignStatus()) || ActivitySignStatus.APPROVED.equals(sign.getSignStatus()))) {
            throw new BizException("当前报名状态不可取消");
        }
        sign.setSignStatus(ActivitySignStatus.CANCELED);
        resetAttendance(sign);
        activitySignRepository.save(sign);
        refreshActivityCapacityAndStatus(activity);
    }

    public List<Map<String, Object>> mySignedActivities(CurrentUser currentUser) {
        Long userId = requireCurrentUserId(currentUser);
        List<ActivitySign> signList = activitySignRepository.findByUserIdOrderBySignTimeDesc(userId);
        List<Long> activityIds = signList.stream().map(ActivitySign::getActivityId).distinct().toList();
        Map<Long, Activity> activityMap = activityRepository.findAllById(activityIds).stream()
                .collect(Collectors.toMap(Activity::getActivityId, item -> item));

        return signList.stream()
                .map(sign -> {
                    Activity activity = activityMap.get(sign.getActivityId());
                    if (activity == null) return null;
                    Map<String, Object> map = toActivityVO(activity, userId);
                    map.put("signId", sign.getSignId());
                    map.put("signTime", sign.getSignTime());
                    map.put("isCheckin", sign.getIsCheckin());
                    map.put("signStatus", sign.getSignStatus());
                    return map;
                })
                .filter(item -> item != null)
                .collect(Collectors.toList());
    }

    public List<Map<String, Object>> myPublishedActivities(CurrentUser currentUser) {
        Long userId = requireCurrentUserId(currentUser);
        return activityRepository.findByUserIdOrderByCreateTimeDesc(userId).stream()
                .map(activity -> toActivityVO(activity, userId))
                .collect(Collectors.toList());
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Activity updateStatus(Long activityId, String status) {
        Activity activity = lockActivity(activityId);
        String normalizedStatus = normalizeActivityStatus(status);
        String current = resolveActivityStatus(activity);
        boolean closing = ActivityStatus.CANCELED.equals(normalizedStatus) || ActivityStatus.ENDED.equals(normalizedStatus);
        if (!closing && (ActivityStatus.CANCELED.equals(current) || ActivityStatus.ENDED.equals(current) || isExpired(activity))) {
            throw new BizException("活动已取消或已结束，无法重新开放");
        }
        activity.setActivityStatus(normalizedStatus);
        activity.setStatus(normalizedStatus);
        if (ActivityStatus.PENDING_REVIEW.equals(normalizedStatus)) {
            activity.setReviewStatus(ActivityReviewStatus.PENDING);
        } else if (ActivityStatus.REVIEW_REJECTED.equals(normalizedStatus)) {
            activity.setReviewStatus(ActivityReviewStatus.REJECTED);
        } else {
            activity.setReviewStatus(ActivityReviewStatus.APPROVED);
        }
        refreshActivityCapacityAndStatus(activity);
        return activityRepository.save(activity);
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public Activity review(Long activityId, String reviewStatus) {
        if (ActivityReviewStatus.APPROVED.equals(reviewStatus)) {
            return updateStatus(activityId, ActivityStatus.SIGNUP_OPEN);
        }
        if (ActivityReviewStatus.REJECTED.equals(reviewStatus)) {
            return updateStatus(activityId, ActivityStatus.REVIEW_REJECTED);
        }
        throw new BizException("审核状态不合法");
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void delete(CurrentUser currentUser, Long activityId, boolean isAdmin) {
        Long currentUserId = requireCurrentUserId(currentUser);
        boolean adminMode = requireAdminModeIfRequested(currentUser, isAdmin);
        Activity activity = lockActivity(activityId);
        boolean isOwner = activity.getUserId().equals(currentUserId);
        if (!isOwner && !adminMode) {
            throw new BizException("无权删除活动");
        }
        if (adminMode) {
            activityRepository.delete(activity);
            return;
        }
        activity.setSignNum(approvedCount(activity));
        activity.setActivityStatus(ActivityStatus.CANCELED);
        activity.setStatus(ActivityStatus.CANCELED);
        activityRepository.save(activity);
    }

    public Activity getActivity(Long activityId) {
        InputValidator.positiveId(activityId, "活动ID");
        return activityRepository.findById(activityId).orElseThrow(() -> new BizException("活动不存在"));
    }

    private Map<String, Object> toActivityVO(Activity activity, Long userId) {
        Map<String, Object> map = new HashMap<>();
        String recordedStatus = resolveActivityStatus(activity);
        // Public display only. Do not rewrite historical records or change sign/check-in state.
        String activityStatus = (ActivityStatus.SIGNUP_OPEN.equals(recordedStatus) || ActivityStatus.FULL.equals(recordedStatus))
                && isExpired(activity) ? ActivityStatus.ENDED : recordedStatus;
        map.put("activityId", activity.getActivityId());
        map.put("userId", activity.getUserId());
        map.put("title", activity.getTitle());
        map.put("content", activity.getContent());
        map.put("activityDesc", firstNonBlank(activity.getActivityDesc(), activity.getContent()));
        map.put("place", activity.getPlace());
        map.put("placeId", activity.getPlaceId());
        map.put("address", activity.getAddress());
        map.put("city", activity.getCity());
        map.put("district", activity.getDistrict());
        map.put("longitude", activity.getLongitude());
        map.put("latitude", activity.getLatitude());
        map.put("activityTime", activity.getActivityTime());
        map.put("maxNum", activity.getMaxNum());
        map.put("signNum", activity.getSignNum());
        map.put("activityType", activity.getActivityType());
        map.put("reviewStatus", activity.getReviewStatus());
        map.put("activityStatus", activityStatus);
        map.put("status", activityStatus);
        map.put("spotsLeft", spotsLeft(activity));
        map.put("full", ActivityStatus.FULL.equals(activityStatus)
                || (activity.getMaxNum() != null && (activity.getSignNum() == null ? 0 : activity.getSignNum()) >= activity.getMaxNum()));
        map.put("safetyCompanion", safetyCompanion(activity, activityStatus));
        map.put("postEventActions", postEventActions(activity, activityStatus));
        map.put("createTime", activity.getCreateTime());
        User user = userRepository.findById(activity.getUserId()).orElse(null);
        map.put("publisherName", user == null ? "已注销用户" : user.getUsername());
        if (userId != null) {
            activitySignRepository.findByActivityIdAndUserId(activity.getActivityId(), userId)
                    .ifPresentOrElse(sign -> applyParticipationState(map, sign, activity, activityStatus),
                            () -> applyParticipationState(map, null, activity, activityStatus));
        }
        return map;
    }

    private void applyParticipationState(Map<String, Object> map, ActivitySign sign, Activity activity, String activityStatus) {
        String signStatus = sign == null ? null : sign.getSignStatus();
        boolean activeSign = ActivitySignStatus.PENDING_CONFIRM.equals(signStatus) || ActivitySignStatus.APPROVED.equals(signStatus);
        boolean checkedIn = sign != null && "1".equals(sign.getIsCheckin());
        boolean arrivalConfirmed = sign != null && "1".equals(sign.getArrivalConfirmed());
        boolean returnConfirmed = sign != null && "1".equals(sign.getReturnConfirmed());
        boolean expired = isExpired(activity);
        map.put("signed", activeSign);
        map.put("signId", sign == null ? null : sign.getSignId());
        map.put("signStatus", signStatus);
        map.put("isCheckin", checkedIn ? "1" : "0");
        map.put("arrivalConfirmed", arrivalConfirmed ? "1" : "0");
        map.put("returnConfirmed", returnConfirmed ? "1" : "0");
        map.put("arrivalConfirmTime", sign == null ? null : sign.getArrivalConfirmTime());
        map.put("returnConfirmTime", sign == null ? null : sign.getReturnConfirmTime());
        map.put("participationState", participationState(signStatus, checkedIn));
        map.put("canJoin", !activeSign && !expired && ActivityStatus.SIGNUP_OPEN.equals(activityStatus));
        map.put("canCancelSign", activeSign && !expired
                && !ActivityStatus.CANCELED.equals(activityStatus)
                && !ActivityStatus.ENDED.equals(activityStatus));
        map.put("canCheckin", ActivitySignStatus.APPROVED.equals(signStatus) && !checkedIn
                && !ActivityStatus.CANCELED.equals(activityStatus));
        map.put("canConfirmArrival", ActivitySignStatus.APPROVED.equals(signStatus) && !arrivalConfirmed
                && !ActivityStatus.CANCELED.equals(activityStatus));
        map.put("canConfirmReturn", ActivitySignStatus.APPROVED.equals(signStatus) && !returnConfirmed
                && (checkedIn || expired || ActivityStatus.ENDED.equals(activityStatus)));
        map.put("canReviewAfterEvent", checkedIn && (expired || ActivityStatus.ENDED.equals(activityStatus)));
    }

    private String participationState(String signStatus, boolean checkedIn) {
        if (checkedIn) {
            return "CHECKED_IN";
        }
        if (ActivitySignStatus.APPROVED.equals(signStatus)) {
            return "APPROVED";
        }
        if (ActivitySignStatus.PENDING_CONFIRM.equals(signStatus)) {
            return "PENDING_CONFIRM";
        }
        if (ActivitySignStatus.REJECTED.equals(signStatus)) {
            return "REJECTED";
        }
        if (ActivitySignStatus.CANCELED.equals(signStatus)) {
            return "CANCELED";
        }
        return "NONE";
    }

    private Integer spotsLeft(Activity activity) {
        if (activity.getMaxNum() == null) {
            return null;
        }
        return Math.max(activity.getMaxNum() - (activity.getSignNum() == null ? 0 : activity.getSignNum()), 0);
    }

    private List<Map<String, Object>> postEventActions(Activity activity, String activityStatus) {
        if (!ActivityStatus.ENDED.equals(activityStatus)) {
            return List.of();
        }
        List<Map<String, Object>> actions = new ArrayList<>();
        if (activity.getPlaceId() != null) {
            actions.add(Map.of(
                    "key", "REVIEW_PLACE",
                    "label", "Review place",
                    "targetType", "PLACE",
                    "targetId", activity.getPlaceId()
            ));
        }
        actions.add(Map.of(
                "key", "WRITE_RECAP_POST",
                "label", "Write recap post",
                "targetType", "POST",
                "targetId", activity.getActivityId()
        ));
        actions.add(Map.of(
                "key", "SHARE_MEDIA",
                "label", "Share photos or clips",
                "targetType", "ACTIVITY",
                "targetId", activity.getActivityId()
        ));
        return actions;
    }

    private Map<String, Object> safetyCompanion(Activity activity, String activityStatus) {
        boolean nightSession = activity.getActivityTime() != null && activity.getActivityTime().getHour() >= 19;
        boolean ended = ActivityStatus.ENDED.equals(activityStatus);
        Map<String, Object> map = new HashMap<>();
        map.put("nightSession", nightSession);
        map.put("shareLocationHint", "Share your live location with a trusted contact before leaving for the spot.");
        map.put("arrivalConfirmationHint", ended
                ? "After the session, confirm arrival home or mark that you left safely."
                : "When you reach the spot, confirm arrival so friends know you are safe.");
        map.put("weatherReminder", "Check rain, wind, ground moisture, and lighting before skating.");
        map.put("protectiveGearReminder", "Bring helmet, wrist guards, and water, especially for new tricks.");
        map.put("emergencyContactHint", "Keep one emergency contact reachable during the activity.");
        return map;
    }

    // All writers take the parent lock before reading any sign, including attendance
    // updates that Hibernate writes back as a whole row.
    private Activity lockActivity(Long activityId) {
        InputValidator.positiveId(activityId, "活动ID");
        return activityRepository.findLockedByActivityId(activityId).orElseThrow(() -> new BizException("活动不存在"));
    }

    private void resetAttendance(ActivitySign sign) {
        sign.setIsCheckin("0");
        sign.setArrivalConfirmed("0");
        sign.setReturnConfirmed("0");
        sign.setArrivalConfirmTime(null);
        sign.setReturnConfirmTime(null);
    }

    private boolean acceptsChanges(Activity activity) {
        String status = resolveActivityStatus(activity);
        return ActivityReviewStatus.APPROVED.equals(activity.getReviewStatus())
                && (ActivityStatus.SIGNUP_OPEN.equals(status) || ActivityStatus.FULL.equals(status));
    }

    private int approvedCount(Activity activity) {
        return Math.toIntExact(activitySignRepository.countByActivityIdAndSignStatus(
                activity.getActivityId(), ActivitySignStatus.APPROVED));
    }

    private void refreshActivityCapacityAndStatus(Activity activity) {
        int count = approvedCount(activity);
        activity.setSignNum(count);
        if (!acceptsChanges(activity) || isExpired(activity)) return;
        String status = activity.getMaxNum() != null && count >= activity.getMaxNum()
                ? ActivityStatus.FULL : ActivityStatus.SIGNUP_OPEN;
        activity.setActivityStatus(status);
        activity.setStatus(status);
    }

    private String resolveActivityStatus(Activity activity) {
        if (StringUtils.hasText(activity.getActivityStatus())) {
            return activity.getActivityStatus();
        }
        return normalizeActivityStatus(activity.getStatus());
    }

    private boolean isExpired(Activity activity) {
        return activity.getActivityTime() != null && activity.getActivityTime().isBefore(LocalDateTime.now(ACTIVITY_ZONE));
    }

    private String normalizeActivityStatus(String status) {
        if (ActivityStatus.isValid(status)) {
            return status;
        }
        if ("0".equals(status)) {
            return ActivityStatus.SIGNUP_OPEN;
        }
        if ("1".equals(status)) {
            return ActivityStatus.ENDED;
        }
        throw new BizException("活动状态不合法");
    }

    private Long requireCurrentUserId(CurrentUser currentUser) {
        if (currentUser == null || currentUser.id() == null) {
            throw new BizException("用户未登录，请先认证");
        }
        return currentUser.id();
    }

    private boolean requireAdminModeIfRequested(CurrentUser currentUser, boolean isAdmin) {
        boolean adminMode = isAdmin && currentUser != null && "ADMIN".equalsIgnoreCase(currentUser.role());
        if (isAdmin && !adminMode) {
            throw new BizException("无管理员操作权限");
        }
        return adminMode;
    }

    private void validateCreateRequest(ActivityCreateRequest request) {
        String title = trimToNull(request.getTitle());
        String activityType = trimToNull(request.getActivityType());
        String place = trimToNull(request.getPlace());
        String activityDesc = trimToNull(request.getActivityDesc());
        Integer maxNum = request.getMaxNum();
        LocalDateTime activityTime = request.getActivityTime();

        if (!StringUtils.hasText(title)) {
            throw new BizException("活动标题不能为空");
        }
        if (!StringUtils.hasText(activityType)) {
            throw new BizException("活动类型不能为空");
        }
        if (!StringUtils.hasText(place)) {
            throw new BizException("活动地点不能为空");
        }
        if (!StringUtils.hasText(activityDesc)) {
            throw new BizException("活动说明不能为空");
        }
        if (activityDesc.length() < 10) {
            throw new BizException("活动说明不能过短");
        }
        if (activityTime == null) {
            throw new BizException("活动时间不能为空");
        }
        if (activityTime.isBefore(LocalDateTime.now(ACTIVITY_ZONE))) {
            throw new BizException("活动时间不能早于当前时间");
        }
        if (maxNum == null) {
            throw new BizException("人数上限不能为空");
        }
        if (maxNum < 2 || maxNum > 6) {
            throw new BizException("普通用户发布活动人数上限需在 2 到 6 人之间");
        }
    }

    private Integer normalizeMaxNum(Integer maxNum) {
        if (maxNum == null || maxNum <= 0) {
            return null;
        }
        return maxNum;
    }

    private String trimToNull(String value) {
        if (!StringUtils.hasText(value)) {
            return null;
        }
        return value.trim();
    }

    private String firstNonBlank(String first, String fallback) {
        String normalizedFirst = trimToNull(first);
        return normalizedFirst == null ? trimToNull(fallback) : normalizedFirst;
    }

    private String normalizeKeyword(String value) {
        if (!StringUtils.hasText(value)) {
            return null;
        }
        return InputValidator.likeKeyword(value, 50, "搜索关键词");
    }
}
