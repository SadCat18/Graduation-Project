package com.skatehub.board;

import com.skatehub.util.ApiResponse;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.skatehub.util.PageResult;
import com.skatehub.service.MemberIdentityService;
import com.skatehub.util.SecurityUtils;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.*;

import static com.skatehub.board.GearUpdateDtos.*;

@RestController
@RequestMapping("/api")
@RequiredArgsConstructor
public class GearUpdateController {
    private final MemberIdentityService identity;
    private final GearUpdateService updates;
    private final BoardDatasetValidator json;

    @PostMapping(value = "/user/gear-updates", consumes = "application/json")
    @PreAuthorize("hasAnyRole('USER', 'ADMIN')")
    public ApiResponse<Proposal> submit(HttpServletRequest request) throws IOException {
        return ApiResponse.success(updates.submit(identity.current().id(), json.read(request.getInputStream())));
    }

    @GetMapping("/user/gear-updates")
    @PreAuthorize("hasAnyRole('USER', 'ADMIN')")
    public ApiResponse<PageResult<Proposal>> own(@RequestParam(defaultValue = "1") int page,
                                                @RequestParam(defaultValue = "20") int size) {
        return ApiResponse.success(updates.own(identity.current().id(), page, size));
    }

    @GetMapping("/admin/gear-updates")
    @PreAuthorize("hasRole('ADMIN')")
    public ApiResponse<PageResult<AdminProposal>> queue(@RequestParam(defaultValue = "PENDING") String status,
                                                       @RequestParam(defaultValue = "1") int page,
                                                       @RequestParam(defaultValue = "20") int size) {
        return ApiResponse.success(updates.queue("ALL".equals(status) ? null : status, page, size));
    }

    @PostMapping(value = "/admin/gear-updates", consumes = "application/json")
    @PreAuthorize("hasRole('ADMIN')")
    public ApiResponse<Proposal> submitAdmin(HttpServletRequest request) throws IOException {
        return ApiResponse.success(updates.submitAdmin(SecurityUtils.currentUser().id(), json.read(request.getInputStream())));
    }

    @GetMapping("/admin/gear-updates/targets")
    @PreAuthorize("hasRole('ADMIN')")
    public ApiResponse<ArrayNode> targets(@RequestParam String query) {
        return ApiResponse.success(updates.targets(query));
    }

    @GetMapping("/admin/gear-updates/{id}")
    @PreAuthorize("hasRole('ADMIN')")
    public ApiResponse<Detail> detail(@PathVariable Long id, @RequestParam(required = false) String productKey) {
        return ApiResponse.success(updates.detail(id, productKey));
    }

    @PostMapping(value = "/admin/gear-updates/{id}/preview", consumes = "application/json")
    @PreAuthorize("hasRole('ADMIN')")
    public ApiResponse<Preview> preview(@PathVariable Long id, HttpServletRequest request) throws IOException {
        return ApiResponse.success(updates.preview(id, json.read(request.getInputStream())));
    }

    @PostMapping(value = "/admin/gear-updates/{id}/review", consumes = "application/json")
    @PreAuthorize("hasRole('ADMIN')")
    public ApiResponse<AdminProposal> review(@PathVariable Long id, HttpServletRequest request) throws IOException {
        return ApiResponse.success(updates.review(id, SecurityUtils.currentUser().id(), json.read(request.getInputStream())));
    }
}
