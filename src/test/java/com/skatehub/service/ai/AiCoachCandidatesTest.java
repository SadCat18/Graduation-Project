package com.skatehub.service.ai;

import com.skatehub.SkateHubApplication;
import com.skatehub.pojo.Post;
import com.skatehub.pojo.skate.TrainingTask;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ContextConfiguration;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

@ContextConfiguration(classes = SkateHubApplication.class)
@DataJpaTest(showSql = false, properties = {"spring.flyway.enabled=false", "spring.jpa.hibernate.ddl-auto=create-drop"})
@Import({AiCoachCandidates.class, AiCoachRagService.class})
class AiCoachCandidatesTest {
    @Autowired AiCoachCandidates candidates;
    @Autowired AiCoachRagService service;
    @Autowired JdbcTemplate db;

    @Test
    void distinctTitleTermsOutrankRepeatedGenericMatchesBeforeLimit() {
        for (int i = 1; i <= 40; i++) {
            db.update("insert into tb_post(post_id,user_id,title) values(?,1,'练习 练习 练习')", i);
        }
        db.update("insert into tb_post(post_id,user_id,title) values(88,1,'转向 Pivot 练习'),(87,1,'练习 PIVOT'),(86,1,'pivot 练习')");
        assertThat(candidates.posts(List.of("练习", "pivot", "转向"))).hasSize(32)
                .extracting(Post::getPostId).startsWith(88L, 86L, 87L, 1L, 2L);
    }

    @Test
    void exactFootBrakeLessonStillPrecedesBroaderTitleMatches() {
        db.update("insert into tb_video(video_id,user_id,title,url) values(1,1,'刹车 入门 练习',''),(2,1,'Foot-Braking','')");
        assertThat(candidates.videos(List.of("脚刹", "刹车", "入门", "练习", "foot-braking")))
                .extracting(video -> video.getVideoId()).containsExactly(2L, 1L);
    }

    @Test
    void filtersBeforeLimitAndResolvesTasksOnlyThroughVisiblePlans() {
        db.update("insert into tb_training_plan(plan_id,plan_name,status) values(1,'隐藏','0'),(2,'公开','1')");
        for (int i = 1; i <= 40; i++) {
            db.update("insert into tb_training_task(task_id,plan_id,task_title) values(?,1,'Ollie')", i);
            db.update("insert into tb_skate_equipment(equipment_id,equipment_name,status) values(?,'Ollie','0')", i);
            db.update("insert into tb_post(post_id,user_id,title,content) values(?,1,'练习','OLLIE')", i);
        }
        db.update("insert into tb_training_task(task_id,plan_id,task_title) values(41,2,'Ollie')");
        db.update("insert into tb_skate_equipment(equipment_id,equipment_name,status) values(41,'Ollie','1')");
        db.update("insert into tb_post(post_id,user_id,title) values(41,1,'Ollie')");
        db.update("insert into tb_skate_trick(trick_id,trick_name,status) values(42,'Ollie','0')");
        var terms = List.of("ollie");
        assertThat(candidates.tasks(terms)).extracting(TrainingTask::getTaskId).containsExactly(41L);
        assertThat(candidates.equipment(terms)).singleElement().satisfies(e -> assertThat(e.getEquipmentId()).isEqualTo(41L));
        assertThat(candidates.tricks(terms)).isEmpty();
        assertThat(candidates.posts(terms)).hasSize(32).extracting(Post::getPostId).startsWith(41L, 1L, 2L);
        assertThat(service.retrieve("ollie").chunks()).extracting(AiCoachRagChunk::routePath)
                .contains("/skate?tab=training&planId=2&taskId=41", "/skate?tab=equipment&equipmentId=41", "/community/post/41");
    }
}
