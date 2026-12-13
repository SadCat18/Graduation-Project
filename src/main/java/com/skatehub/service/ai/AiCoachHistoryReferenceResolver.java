package com.skatehub.service.ai;

import com.skatehub.dao.PostRepository;
import com.skatehub.dao.SkateEquipmentRepository;
import com.skatehub.dao.SkateTrickRepository;
import com.skatehub.dao.TrainingPlanRepository;
import com.skatehub.dao.TrainingTaskRepository;
import com.skatehub.dao.VideoRepository;
import com.skatehub.pojo.ai.AiCoachReferenceResponse;
import com.skatehub.pojo.skate.TrainingPlan;
import com.skatehub.pojo.skate.TrainingTask;
import com.skatehub.service.ai.AiCoachHistoryMetadata.ReferenceKey;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class AiCoachHistoryReferenceResolver {
    private final SkateTrickRepository tricks;
    private final SkateEquipmentRepository equipment;
    private final TrainingPlanRepository plans;
    private final TrainingTaskRepository tasks;
    private final VideoRepository videos;
    private final PostRepository posts;

    Map<ReferenceKey, AiCoachReferenceResponse> resolve(List<AiCoachHistoryMetadata> history) {
        Map<String, Set<Long>> ids = history.stream().flatMap(metadata -> metadata.references().stream())
                .filter(key -> key.type() != null && key.id() != null)
                .collect(Collectors.groupingBy(ReferenceKey::type,
                        Collectors.mapping(ReferenceKey::id, Collectors.toSet())));
        Map<ReferenceKey, AiCoachReferenceResponse> result = new HashMap<>();
        if (ids.containsKey("POST")) {
            posts.findAllById(ids.get("POST")).forEach(post ->
                    add(result, "POST", post.getPostId(), post.getTitle(), "Post"));
        }
        if (ids.containsKey("VIDEO")) {
            videos.findAllById(ids.get("VIDEO")).forEach(video ->
                    add(result, "VIDEO", video.getVideoId(), video.getTitle(), "Video"));
        }
        if (ids.containsKey("TRICK")) {
            tricks.findAllById(ids.get("TRICK")).stream().filter(trick -> "1".equals(trick.getStatus()))
                    .forEach(trick -> add(result, "TRICK", trick.getTrickId(), trick.getTrickName(), "Skate trick"));
        }
        if (ids.containsKey("EQUIPMENT")) {
            equipment.findAllById(ids.get("EQUIPMENT")).stream().filter(item -> "1".equals(item.getStatus()))
                    .forEach(item -> add(result, "EQUIPMENT", item.getEquipmentId(), item.getEquipmentName(), "Equipment"));
        }
        Set<Long> requestedPlans = ids.getOrDefault("TRAINING_PLAN", Set.of());
        Set<Long> planIds = new HashSet<>(requestedPlans);
        List<TrainingTask> foundTasks = ids.containsKey("TRAINING_TASK")
                ? tasks.findAllById(ids.get("TRAINING_TASK")) : List.of();
        foundTasks.stream().map(TrainingTask::getPlanId).filter(Objects::nonNull).forEach(planIds::add);
        if (!planIds.isEmpty()) {
            List<TrainingPlan> visiblePlans = plans.findAllById(planIds).stream()
                    .filter(plan -> "1".equals(plan.getStatus())).toList();
            Set<Long> visiblePlanIds = visiblePlans.stream().map(TrainingPlan::getPlanId).collect(Collectors.toSet());
            visiblePlans.stream().filter(plan -> requestedPlans.contains(plan.getPlanId())).forEach(plan ->
                    add(result, "TRAINING_PLAN", plan.getPlanId(), plan.getPlanName(), "Training plan"));
            foundTasks.stream().filter(task -> visiblePlanIds.contains(task.getPlanId())).forEach(task ->
                    add(result, "TRAINING_TASK", task.getTaskId(), task.getTaskTitle(), "Training task",
                            AiCoachReferenceRoutes.forTask(task.getPlanId(), task.getTaskId())));
        }
        if (ids.getOrDefault("FAQ", Set.of()).contains(0L)) {
            add(result, "FAQ", 0L, "滑板摔倒与疼痛安全提醒", "");
        }
        return result;
    }

    private void add(Map<ReferenceKey, AiCoachReferenceResponse> result, String type, Long id,
                     String title, String fallback) {
        add(result, type, id, title, fallback, AiCoachReferenceRoutes.forSource(type, id));
    }

    private void add(Map<ReferenceKey, AiCoachReferenceResponse> result, String type, Long id,
                     String title, String fallback, String route) {
        result.put(new ReferenceKey(type, id), AiCoachReferenceResponse.builder()
                .sourceType(type).sourceId(id).title(title == null || title.isBlank() ? fallback : title)
                .routePath(route)
                .build());
    }
}
