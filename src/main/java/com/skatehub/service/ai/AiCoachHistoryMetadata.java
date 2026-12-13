package com.skatehub.service.ai;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.skatehub.pojo.ai.AiCoachChatResponse;

import java.util.List;

/** Stores only reference identity, never snippets, titles, or URLs. */
record AiCoachHistoryMetadata(List<String> suggestions, List<ReferenceKey> references) {
    private static final ObjectMapper JSON = new ObjectMapper();
    private static final AiCoachHistoryMetadata EMPTY = new AiCoachHistoryMetadata(List.of(), List.of());

    record ReferenceKey(String type, Long id) { }

    AiCoachHistoryMetadata {
        suggestions = suggestions == null ? List.of() : List.copyOf(suggestions);
        references = references == null ? List.of() : List.copyOf(references);
    }

    static String encode(AiCoachChatResponse response) {
        var references = response.getReferences().stream()
                .filter(reference -> reference.getSourceType() != null && reference.getSourceId() != null)
                .map(reference -> new ReferenceKey(reference.getSourceType(), reference.getSourceId()))
                .distinct()
                .toList();
        try {
            return JSON.writeValueAsString(new AiCoachHistoryMetadata(response.getSuggestions(), references));
        } catch (com.fasterxml.jackson.core.JsonProcessingException error) {
            throw new IllegalStateException("Cannot encode coach message metadata", error);
        }
    }

    static AiCoachHistoryMetadata decode(String value) {
        if (value == null || value.isBlank()) return EMPTY;
        try {
            var decoded = JSON.readValue(value, AiCoachHistoryMetadata.class);
            return decoded == null ? EMPTY : decoded;
        } catch (com.fasterxml.jackson.core.JsonProcessingException error) {
            return EMPTY;
        }
    }
}
