package com.skatehub.service.ai;

import com.skatehub.pojo.Post;
import com.skatehub.pojo.Video;
import com.skatehub.pojo.skate.SkateEquipment;
import com.skatehub.pojo.skate.SkateTrick;
import com.skatehub.pojo.skate.TrainingPlan;
import com.skatehub.pojo.skate.TrainingTask;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class AiCoachRagServiceTest {

    @Mock private AiCoachCandidates candidates;
    private AiCoachRagService service;

    @BeforeEach
    void setUp() {
        service = new AiCoachRagService(candidates);
    }

    @Test
    void retrievesMatchingTrickAsPromptReference() {
        SkateTrick trick = new SkateTrick();
        trick.setTrickId(7L);
        trick.setTrickName("Ollie 基础练习");
        trick.setCategory("入门动作");
        trick.setDescription("后脚点板，前脚刷板，保持重心在板上方。");
        when(candidates.tricks(anyList())).thenReturn(List.of(trick));

        AiCoachRagContext context = service.retrieve("Ollie 总是跳不起来怎么办");

        assertThat(context.chunks()).hasSize(1);
        assertThat(context.chunks().get(0).sourceType()).isEqualTo("TRICK");
        assertThat(context.chunks().get(0).sourceId()).isEqualTo(7L);
        assertThat(context.chunks().get(0).routePath()).isEqualTo("/skate?tab=tricks&trickId=7");
        assertThat(context.promptText())
                .contains("Station reference material")
                .contains("Ollie 基础练习")
                .contains("/skate");
    }

    @Test
    void retrievesSafetyReferenceForInjuryQuestion() {
        AiCoachRagContext context = service.retrieve("练习摔倒后手腕疼还肿了怎么办");

        assertThat(context.chunks()).isNotEmpty();
        assertThat(context.chunks().get(0).sourceType()).isEqualTo("FAQ");
        assertThat(context.promptText()).contains("不要做医学诊断");
    }

    @Test
    void returnsEmptyContextForBlankQuestion() {
        AiCoachRagContext context = service.retrieve("   ");

        assertThat(context.chunks()).isEmpty();
        assertThat(context.promptText()).isBlank();
    }

    @Test
    void returnsEmptyContextWhenNoKnowledgeMatches() {
        SkateTrick trick = new SkateTrick();
        trick.setTrickId(7L);
        trick.setTrickName("Ollie");
        trick.setDescription("Pop and slide the front foot.");
        when(candidates.tricks(anyList())).thenReturn(List.of(trick));

        AiCoachRagContext context = service.retrieve("How do I cook pasta?");

        assertThat(context.chunks()).isEmpty();
        assertThat(context.promptText()).isBlank();
    }

    @Test
    void retrievesEquipmentReferenceForGearQuestion() {
        SkateEquipment equipment = new SkateEquipment();
        equipment.setEquipmentId(9L);
        equipment.setEquipmentName("Beginner helmet and wrist guard set");
        equipment.setCategory("protective gear");
        equipment.setSuitableLevel("beginner");
        equipment.setSpecParams("helmet, wrist guard, knee pad");
        equipment.setDescription("Protective gear for new skaters practicing falls and basic balance.");
        when(candidates.equipment(anyList())).thenReturn(List.of(equipment));

        AiCoachRagContext context = service.retrieve("What protective gear should a beginner wear?");

        assertThat(context.chunks()).hasSize(1);
        assertThat(context.chunks().get(0).sourceType()).isEqualTo("EQUIPMENT");
        assertThat(context.chunks().get(0).sourceId()).isEqualTo(9L);
        assertThat(context.chunks().get(0).routePath()).isEqualTo("/skate?tab=equipment&equipmentId=9");
        assertThat(context.chunks().get(0).matchSignals()).contains("semantic:protective-gear");
    }

    @Test
    void hybridRetrievalExposesKeywordAndSemanticSignals() {
        TrainingPlan plan = new TrainingPlan();
        plan.setPlanId(11L);
        plan.setPlanName("Beginner pop balance plan");
        plan.setPlanType("beginner");
        plan.setDescription("Build board control before ollie practice.");
        when(candidates.plans(anyList())).thenReturn(List.of(plan));

        AiCoachRagContext context = service.retrieve("ollie pop balance for beginner");

        assertThat(context.chunks()).isNotEmpty();
        assertThat(context.chunks().get(0).matchSignals())
                .contains("keyword:ollie", "semantic:beginner", "semantic:balance");
        assertThat(context.promptText()).contains("Signals:");
    }

    @Test
    void limitsReferencesToFiveChunks() {
        TrainingPlan plan = new TrainingPlan();
        plan.setPlanId(1L);
        plan.setPlanName("Ollie 入门训练计划");
        plan.setPlanType("入门");
        plan.setDescription("每天练习 Ollie 起跳和平衡。");

        TrainingTask task = new TrainingTask();
        task.setTaskId(2L);
        task.setPlanId(1L);
        task.setTaskTitle("Ollie 点板训练");
        task.setTaskContent("重复练习点板和刷板。");

        Video video = new Video();
        video.setVideoId(3L);
        video.setTitle("Ollie 教学视频");
        video.setIntro("分解 Ollie 起跳动作。");

        Post post = new Post();
        post.setPostId(4L);
        post.setTitle("Ollie 常见错误");
        post.setCategory("技巧交流");
        post.setContent("很多新手起跳时重心后仰。");

        when(candidates.plans(anyList())).thenReturn(List.of(plan, plan));
        when(candidates.tasks(anyList())).thenReturn(List.of(task, task));
        when(candidates.videos(anyList())).thenReturn(List.of(video, video));
        Post another = new Post();
        another.setPostId(1L);
        another.setTitle("Ollie 新手起跳训练");
        Post sixth = new Post();
        sixth.setPostId(5L);
        sixth.setTitle("Ollie 翻板");
        when(candidates.posts(anyList())).thenReturn(List.of(post, post, another, sixth));

        AiCoachRagContext context = service.retrieve("Ollie 新手训练");

        assertThat(context.chunks()).hasSize(5)
                .extracting(c -> c.sourceType() + ":" + c.sourceId()).doesNotHaveDuplicates()
                .contains("TRAINING_PLAN:1", "POST:1");
    }

    @Test
    void footBrakeUsesExactLessonBeforeGenericBeginnerMatchWithoutPromisingPlayback() {
        Video brake = new Video();
        brake.setVideoId(2L);
        brake.setTitle("AI 老师：脚刹和低速控板");
        brake.setIntro("低速下逐步刹停。");
        brake.setUrl("https://www.bilibili.com");
        Video ollie = new Video();
        ollie.setVideoId(1L);
        ollie.setTitle("Ollie 新手入门");
        ollie.setIntro("跳跃和落地练习。");
        when(candidates.videos(anyList())).thenReturn(List.of(ollie, brake));

        AiCoachRagContext context = service.retrieve("平地新手想练脚刹，不练跳跃，请推荐一条站内内容。");

        assertThat(context.chunks().get(0).routePath()).isEqualTo("/videos/2");
        assertThat(context.promptText()).contains("脚刹和低速控板", "这是课程文字介绍，当前没有可用的播放源");
    }

    @Test
    void signalsDependOnSourceAndTextOnlyNoticeSurvivesTailHit() {
        Video video = new Video();
        video.setVideoId(21L);
        video.setTitle("初级课");
        video.setIntro("基础说明。".repeat(80) + "脚刹时不要猛踩。");
        when(candidates.videos(anyList())).thenReturn(List.of(video));
        var result = service.retrieve("刹车 ollie helmet");
        assertThat(result.chunks()).singleElement().satisfies(chunk -> {
            assertThat(chunk.content()).contains("当前没有可用的播放源", "脚刹时不要猛踩。").hasSizeLessThanOrEqualTo(226);
            assertThat(chunk.matchSignals()).contains("keyword:脚刹")
                    .doesNotContain("keyword:ollie", "keyword:helmet", "semantic:protective-gear");
        });
    }

    @Test
    void longMixedInputProducesOnlyBoundedLiteralTerms() {
        when(candidates.posts(anyList())).thenAnswer(call -> {
            List<String> terms = call.getArgument(0);
            assertThat(terms).hasSize(12).allMatch(s -> s.matches("[a-z0-9一-鿿 -]{1,32}"));
            return List.of();
        });
        assertThat(service.retrieve(".*[a-z]脚刹(helmet) 练习，平衡 ollie skateboard ".repeat(80)).chunks()).isEmpty();
    }
}
