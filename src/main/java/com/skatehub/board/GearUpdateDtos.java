package com.skatehub.board;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

public final class GearUpdateDtos {
    private GearUpdateDtos() {}

    public record Proposal(Long id, String status, String kind, String targetProductKey, Long targetEquipmentId,
                           String title, String details, String sourceUrl, LocalDate observedDate, Instant createdAt,
                           Instant reviewedAt, String reviewNote, String publishedCatalogVersion, Long publishedEquipmentId) {}
    public record AdminProposal(Proposal proposal, String origin, Long contributorId, String feedKey, Long reviewerId) {}
    public record Detail(AdminProposal update, JsonNode current, JsonNode suggestedChanges, JsonNode publishedChanges) {}
    public record Change(String path, JsonNode before, JsonNode after) {}
    public record Preview(String token, List<Change> changes, List<BoardDtos.Issue> errors,
                          JsonNode gaps, JsonNode trial, String quoteUse) {}
}
