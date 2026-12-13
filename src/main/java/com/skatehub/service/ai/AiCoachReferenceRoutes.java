package com.skatehub.service.ai;

final class AiCoachReferenceRoutes {
    private AiCoachReferenceRoutes() { }

    static String forTask(Long planId, Long taskId) {
        return forSource("TRAINING_PLAN", planId) + "&taskId=" + taskId;
    }

    static String forSource(String type, Long id) {
        return switch (type) {
            case "POST" -> "/community/post/" + id;
            case "VIDEO" -> "/videos/" + id;
            case "TRICK" -> "/skate?tab=tricks&trickId=" + id;
            case "TRAINING_PLAN" -> "/skate?tab=training&planId=" + id;
            case "EQUIPMENT" -> "/skate?tab=equipment&equipmentId=" + id;
            default -> "";
        };
    }
}
