package com.skatehub.service.ai;

import com.skatehub.pojo.Post;
import com.skatehub.pojo.Video;
import com.skatehub.pojo.skate.SkateEquipment;
import com.skatehub.pojo.skate.SkateTrick;
import com.skatehub.pojo.skate.TrainingPlan;
import com.skatehub.pojo.skate.TrainingTask;
import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import org.hibernate.Session;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.StringJoiner;

@Repository
@RequiredArgsConstructor
class AiCoachCandidates {
    static final int LIMIT = 32;
    private final EntityManager em;

    List<SkateTrick> tricks(List<String> terms) {
        return find(SkateTrick.class, terms, "tb_skate_trick s", "s.status='1'",
                "s.trick_name", "s.category,s.description", "s.trick_id");
    }

    List<TrainingPlan> plans(List<String> terms) {
        return find(TrainingPlan.class, terms, "tb_training_plan s", "s.status='1'",
                "s.plan_name", "s.plan_type,s.description", "s.plan_id");
    }

    List<TrainingTask> tasks(List<String> terms) {
        return find(TrainingTask.class, terms, "tb_training_task s join tb_training_plan p on p.plan_id=s.plan_id",
                "p.status='1'", "s.task_title", "s.task_content,s.trick_ids", "s.task_id");
    }

    List<Video> videos(List<String> terms) {
        return find(Video.class, terms, "tb_video s", "1=1", "s.title", "s.intro", "s.video_id");
    }

    List<Post> posts(List<String> terms) {
        return find(Post.class, terms, "tb_post s", "1=1", "s.title", "s.category,s.content", "s.post_id");
    }

    List<SkateEquipment> equipment(List<String> terms) {
        return find(SkateEquipment.class, terms, "tb_skate_equipment s", "s.status='1'", "s.equipment_name",
                "s.category,s.brand,s.suitable_level,s.spec_params,s.description", "s.equipment_id");
    }

    private <T> List<T> find(Class<T> type, List<String> terms, String from, String visible,
                             String title, String body, String id) {
        if (terms.isEmpty()) return List.of();
        // Only fixed SQL fragments above; the service emits bounded literal terms, never user regexes.
        String pattern = String.join("|", terms);
        // Rank distinct query terms on the short title before LIMIT, not occurrences in the full body.
        var titleHits = new StringJoiner(" + ");
        for (int i = 0; i < terms.size(); i++) {
            titleHits.add("case when locate(:word" + i + ", lower(" + title + ")) > 0 then 1 else 0 end");
        }
        String priority = type == Video.class && terms.contains("脚刹")
                ? "case when regexp_like(s.title, '脚刹|脚煞|foot[ -]+brak', 'i') then 0 else 1 end, " : "";
        String sql = """
                select s.* from %s
                where %s and regexp_like(concat_ws(' ',%s,%s), :terms, 'i')
                order by %s(%s) desc, %s
                """.formatted(from, visible, title, body, priority, titleHits, id);
        var query = em.unwrap(Session.class).createNativeQuery(sql, type).setParameter("terms", pattern);
        for (int i = 0; i < terms.size(); i++) {
            query.setParameter("word" + i, terms.get(i));
        }
        return query.setMaxResults(LIMIT).getResultList();
    }
}
