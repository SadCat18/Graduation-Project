package com.skatehub.board;

import com.skatehub.util.ApiResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
public class OfficialGearFeedController {
    private final OfficialGearFeedService service;
    public OfficialGearFeedController(OfficialGearFeedService service) { this.service = service; }
    @GetMapping("/api/admin/gear-official/status")
    public ApiResponse<Map<String,Object>> status() { return ApiResponse.success(service.status()); }
}
