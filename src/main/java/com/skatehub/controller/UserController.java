package com.skatehub.controller;

import com.skatehub.util.ApiResponse;
import com.skatehub.pojo.user.PasswordUpdateRequest;
import com.skatehub.pojo.user.UserProfileUpdateRequest;
import com.skatehub.pojo.Message;
import com.skatehub.pojo.User;
import com.skatehub.pojo.ReportRecord;
import com.skatehub.pojo.report.ReportCreateRequest;
import com.skatehub.pojo.place.PlaceReviewCreateRequest;
import com.skatehub.pojo.PlaceReview;
import com.skatehub.pojo.growth.BadgeView;
import com.skatehub.pojo.growth.CheckinCalendarResponse;
import com.skatehub.pojo.growth.CheckinResponse;
import com.skatehub.pojo.growth.CheckinStatusResponse;
import com.skatehub.pojo.growth.LeaderboardResponse;
import com.skatehub.pojo.growth.LevelRoadmapResponse;
import com.skatehub.service.BadgeService;
import com.skatehub.service.CheckinService;
import com.skatehub.service.LeaderboardService;
import com.skatehub.service.PlaceReviewService;
import com.skatehub.service.RecommendationService;
import com.skatehub.service.ReportService;
import com.skatehub.util.CurrentUser;
import com.skatehub.service.MemberIdentityService;
import com.skatehub.util.SecurityUtils;
import com.skatehub.service.UserService;
import com.skatehub.service.UserGrowthService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

import java.time.YearMonth;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api/user")
@RequiredArgsConstructor
@Validated
public class UserController {
    private final MemberIdentityService identity;

    private final UserService userService;
    private final ReportService reportService;
    private final PlaceReviewService placeReviewService;
    private final RecommendationService recommendationService;
    private final CheckinService checkinService;
    private final LeaderboardService leaderboardService;
    private final BadgeService badgeService;
    private final UserGrowthService userGrowthService;

    @GetMapping("/profile")
    public ApiResponse<User> profile() {
        CurrentUser currentUser = identity.current();
        return ApiResponse.success(userService.profile(currentUser));
    }

    @PutMapping("/profile")
    public ApiResponse<User> updateProfile(@RequestBody @Valid UserProfileUpdateRequest request) {
        CurrentUser currentUser = identity.current();
        return ApiResponse.success(userService.updateProfile(currentUser, request));
    }

    @PutMapping("/password")
    @PreAuthorize("hasRole('USER')")
    public ApiResponse<Void> updatePassword(@RequestBody @Valid PasswordUpdateRequest request) {
        CurrentUser currentUser = SecurityUtils.currentUser();
        userService.updatePassword(currentUser, request);
        return ApiResponse.success();
    }

    @GetMapping("/messages")
    public ApiResponse<List<Message>> messages() {
        CurrentUser currentUser = identity.current();
        return ApiResponse.success(userService.myMessages(currentUser));
    }

    @GetMapping("/notifications")
    public ApiResponse<List<Map<String, Object>>> notifications(@RequestParam(required = false) @Pattern(regexp = "(?i)all|[01]", message = "消息状态不合法") String readStatus,
                                                                 @RequestParam(required = false) @Pattern(regexp = "(?i)all|comment|like|activity|system", message = "消息类型不合法") String msgType) {
        CurrentUser currentUser = identity.current();
        return ApiResponse.success(userService.myNotifications(currentUser, readStatus, msgType));
    }

    @PutMapping("/messages/{id}/read")
    public ApiResponse<Void> readMessage(@PathVariable("id") @Positive(message = "id必须为正数") Long messageId) {
        CurrentUser currentUser = identity.current();
        userService.readMessage(currentUser, messageId);
        return ApiResponse.success();
    }

    @PutMapping("/messages/read-all")
    public ApiResponse<Void> readAllMessages() {
        CurrentUser currentUser = identity.current();
        userService.readAllMessages(currentUser);
        return ApiResponse.success();
    }

    @GetMapping("/dashboard")
    public ApiResponse<Map<String, Object>> dashboard() {
        CurrentUser currentUser = identity.current();
        return ApiResponse.success(userService.dashboard(currentUser));
    }

    @GetMapping("/my-content")
    public ApiResponse<Map<String, Object>> myContent() {
        CurrentUser currentUser = identity.current();
        return ApiResponse.success(userService.myContent(currentUser));
    }

    @PostMapping("/reports")
    public ApiResponse<ReportRecord> report(@RequestBody @Valid ReportCreateRequest request) {
        CurrentUser currentUser = identity.current();
        return ApiResponse.success(reportService.create(currentUser, request));
    }

    @PostMapping("/place-reviews")
    public ApiResponse<PlaceReview> createPlaceReview(@RequestBody @Valid PlaceReviewCreateRequest request) {
        CurrentUser currentUser = identity.current();
        return ApiResponse.success(placeReviewService.create(currentUser, request));
    }

    @GetMapping("/recommendations")
    public ApiResponse<Map<String, Object>> recommendations() {
        CurrentUser currentUser = identity.current();
        return ApiResponse.success(recommendationService.recommendForUser(currentUser.id()));
    }

    @PostMapping("/checkin")
    @PreAuthorize("hasAnyRole('USER', 'ADMIN')")
    public ApiResponse<CheckinResponse> checkin() {
        CurrentUser currentUser = identity.current();
        return ApiResponse.success(checkinService.checkin(currentUser.id()));
    }

    @GetMapping("/checkin/status")
    @PreAuthorize("hasAnyRole('USER', 'ADMIN')")
    public ApiResponse<CheckinStatusResponse> checkinStatus() {
        CurrentUser currentUser = identity.current();
        return ApiResponse.success(checkinService.status(currentUser.id()));
    }

    @GetMapping("/checkin/calendar")
    @PreAuthorize("hasAnyRole('USER', 'ADMIN')")
    public ApiResponse<CheckinCalendarResponse> checkinCalendar(
            @RequestParam @Pattern(regexp = "^\\d{4}-(0[1-9]|1[0-2])$") String month) {
        CurrentUser currentUser = identity.current();
        return ApiResponse.success(checkinService.calendar(currentUser.id(), YearMonth.parse(month)));
    }

    @GetMapping("/leaderboard")
    @PreAuthorize("hasAnyRole('USER', 'ADMIN')")
    public ApiResponse<LeaderboardResponse> leaderboard(
            @RequestParam @Pattern(regexp = "^(total|weekly|training|contribution|activity|creation)$") String type,
            @RequestParam(defaultValue = "1") @Positive @Max(10000) Integer page,
            @RequestParam(defaultValue = "20") @Positive @Max(50) Integer size) {
        CurrentUser currentUser = identity.current();
        return ApiResponse.success(leaderboardService.list(type, page, size, currentUser.id()));
    }

    @GetMapping("/badges")
    @PreAuthorize("hasAnyRole('USER', 'ADMIN')")
    public ApiResponse<List<BadgeView>> badges() {
        CurrentUser currentUser = identity.current();
        return ApiResponse.success(badgeService.evaluateAndList(currentUser.id()));
    }

    @GetMapping("/level-roadmap")
    @PreAuthorize("hasAnyRole('USER', 'ADMIN')")
    public ApiResponse<LevelRoadmapResponse> levelRoadmap() {
        CurrentUser currentUser = identity.current();
        return ApiResponse.success(userGrowthService.levelRoadmap(currentUser.id()));
    }
}
