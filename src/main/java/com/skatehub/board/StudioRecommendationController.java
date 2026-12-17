package com.skatehub.board;

import com.fasterxml.jackson.databind.JsonNode;
import com.skatehub.util.ApiResponse;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;

@RestController
@RequestMapping("/api/skate/board-studio")
@RequiredArgsConstructor
public class StudioRecommendationController {
    private final StudioRecommendationService service;
    private final BoardDatasetValidator json;

    @PostMapping(value="/recommend", consumes="application/json")
    public ApiResponse<JsonNode> recommend(HttpServletRequest request) throws IOException {
        return ApiResponse.success(service.recommend(json.read(request.getInputStream())));
    }
}
