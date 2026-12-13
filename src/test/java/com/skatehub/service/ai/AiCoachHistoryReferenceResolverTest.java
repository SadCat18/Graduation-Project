package com.skatehub.service.ai;

import com.skatehub.dao.PostRepository;
import com.skatehub.dao.SkateEquipmentRepository;
import com.skatehub.dao.SkateTrickRepository;
import com.skatehub.dao.TrainingPlanRepository;
import com.skatehub.dao.TrainingTaskRepository;
import com.skatehub.dao.VideoRepository;
import com.skatehub.pojo.skate.SkateTrick;
import com.skatehub.pojo.skate.TrainingPlan;
import com.skatehub.pojo.skate.TrainingTask;
import com.skatehub.service.ai.AiCoachHistoryMetadata.ReferenceKey;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class AiCoachHistoryReferenceResolverTest {

    @Test
    void omitsDeletedOrHiddenSourcesAndRoutesCurrentTaskByItsVisiblePlan() {
        var posts = mock(PostRepository.class);
        var tricks = mock(SkateTrickRepository.class);
        var plans = mock(TrainingPlanRepository.class);
        var tasks = mock(TrainingTaskRepository.class);
        var resolver = new AiCoachHistoryReferenceResolver(tricks, mock(SkateEquipmentRepository.class),
                plans, tasks, mock(VideoRepository.class), posts);
        var deletedPost = new ReferenceKey("POST", 1L);
        var hiddenTrick = new ReferenceKey("TRICK", 2L);
        var hiddenTask = new ReferenceKey("TRAINING_TASK", 3L);
        var visibleTask = new ReferenceKey("TRAINING_TASK", 4L);
        var unknown = new ReferenceKey("UNSUPPORTED", 5L);
        var trick = new SkateTrick();
        trick.setTrickId(2L);
        trick.setStatus("0");
        var hiddenPlan = plan(10L, "0");
        var visiblePlan = plan(11L, "1");
        when(posts.findAllById(Set.of(1L))).thenReturn(List.of());
        when(tricks.findAllById(Set.of(2L))).thenReturn(List.of(trick));
        when(tasks.findAllById(Set.of(3L, 4L))).thenReturn(List.of(task(3L, 10L), task(4L, 11L)));
        when(plans.findAllById(Set.of(10L, 11L))).thenReturn(List.of(hiddenPlan, visiblePlan));

        var references = resolver.resolve(List.of(new AiCoachHistoryMetadata(List.of(),
                List.of(deletedPost, hiddenTrick, hiddenTask, visibleTask, unknown))));

        assertThat(references).containsOnlyKeys(visibleTask);
        assertThat(references.get(visibleTask).getTitle()).isEqualTo("当前任务名");
        assertThat(references.get(visibleTask).getRoutePath())
                .isEqualTo("/skate?tab=training&planId=11&taskId=4");
    }

    private TrainingPlan plan(Long id, String status) {
        var plan = new TrainingPlan();
        plan.setPlanId(id);
        plan.setStatus(status);
        return plan;
    }

    private TrainingTask task(Long id, Long planId) {
        var task = new TrainingTask();
        task.setTaskId(id);
        task.setPlanId(planId);
        task.setTaskTitle("当前任务名");
        return task;
    }
}
