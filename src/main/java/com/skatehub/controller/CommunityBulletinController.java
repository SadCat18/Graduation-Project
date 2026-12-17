package com.skatehub.controller;

import com.skatehub.pojo.CommunityBulletin;
import com.skatehub.pojo.community.CommunityBulletinCreateRequest;
import com.skatehub.service.CommunityBulletinService;
import com.skatehub.util.ApiResponse;
import com.skatehub.util.CurrentUser;
import com.skatehub.service.MemberIdentityService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/bulletins")
@RequiredArgsConstructor
public class CommunityBulletinController {
    private final MemberIdentityService identity;

    private final CommunityBulletinService communityBulletinService;

    @PostMapping
    public ApiResponse<CommunityBulletin> create(@RequestBody @Valid CommunityBulletinCreateRequest request) {
        CurrentUser currentUser = identity.current();
        return ApiResponse.success(communityBulletinService.create(currentUser, request));
    }
}
