package com.skatehub.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.skatehub.SkateHubApplication;
import com.skatehub.dao.CommentRepository;
import com.skatehub.dao.InteractionRepository;
import com.skatehub.dao.PostRepository;
import com.skatehub.dao.SkateEquipmentRepository;
import com.skatehub.dao.UserRepository;
import com.skatehub.pojo.post.PostCreateRequest;
import com.skatehub.pojo.post.PostUpdateRequest;
import com.skatehub.pojo.skate.SkateEquipment;
import com.skatehub.util.BizException;
import com.skatehub.util.CurrentUser;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.test.context.ContextConfiguration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;

@ContextConfiguration(classes = SkateHubApplication.class)
@DataJpaTest(properties = {"spring.flyway.enabled=false", "spring.jpa.hibernate.ddl-auto=create-drop", "spring.jpa.show-sql=false"})
class CommunityEquipmentLinkTest {

    @Autowired PostRepository posts;
    @Autowired CommentRepository comments;
    @Autowired UserRepository users;
    @Autowired InteractionRepository interactions;
    @Autowired SkateEquipmentRepository equipment;
    private final ObjectMapper json = new ObjectMapper();
    private final CurrentUser author = new CurrentUser(81L, "USER", "boarder");
    private PostService service;

    @BeforeEach
    void serviceUsesRealPostAndEquipmentQueries() {
        service = new PostService(posts, comments, users, equipment, interactions, mock(MessageNotifyService.class),
                mock(UserGrowthService.class), mock(ApplicationEventPublisher.class), new ModerationRuleService());
    }

    @Test
    void matchingNamesNeverCrossEquipmentIdsAndFilteredPagesHaveExactTotals() {
        var first = gear("样例滑板轮", "1");
        var second = gear("样例滑板轮", "1");
        var a = create("粗地练习", first.getEquipmentId());
        create("流畅路面", first.getEquipmentId());
        create("粗地练习", second.getEquipmentId());
        create("粗地练习", null);
        var firstPage = service.list("", "", "latest", 1, 1, first.getEquipmentId());
        var nextPage = service.list("", "", "latest", 2, 1, first.getEquipmentId());
        assertThat(firstPage.getTotal()).isEqualTo(2);
        assertThat(firstPage.getList().get(0)).containsEntry("equipmentId", first.getEquipmentId()).containsEntry("equipmentName", first.getEquipmentName());
        assertThat(nextPage.getList().get(0)).containsEntry("postId", a);
        var narrowed = service.list("粗地", "装备讨论", "latest", 1, 10, first.getEquipmentId());
        assertThat(narrowed.getTotal()).isEqualTo(1);
        assertThat(narrowed.getList().get(0)).containsEntry("postId", a);
        assertThat(service.list("", "", "latest", 1, 10).getTotal()).isEqualTo(4);
    }

    @Test
    void attachmentIsOptionalAndOnlyExplicitNullDetachesWhileArchivedContentRemainsReadable() throws Exception {
        var active = gear("样例护具", "1");
        var id = create("旧装备使用经验", active.getEquipmentId());
        active.setStatus("0");
        equipment.saveAndFlush(active);
        var legacyUpdate = json.readValue("""
                {"title":"修改标题","content":"风大时使用旧护具，有一些值得注意的小细节。","category":"装备讨论"}
                """, PostUpdateRequest.class);
        assertThat(legacyUpdate.isEquipmentIdSpecified()).isFalse();
        assertThat(service.update(author, id, legacyUpdate).getEquipmentId()).isEqualTo(active.getEquipmentId());
        assertThat(service.detail(id)).containsEntry("equipmentId", active.getEquipmentId()).containsEntry("equipmentName", null);
        var explicitRemoval = json.readValue("""
                {"title":"编辑后不关联装备","content":"风大时使用旧护具，有一些值得注意的小细节。","category":"装备讨论","equipmentId":null}
                """, PostUpdateRequest.class);
        assertThat(explicitRemoval.isEquipmentIdSpecified()).isTrue();
        assertThat(service.update(author, id, explicitRemoval).getEquipmentId()).isNull();
        assertThat(service.list("", "", "latest", 1, 10, active.getEquipmentId()).getList()).isEmpty();
    }

    @Test
    void changingEquipmentValidatesActiveIdBeforeMutation() {
        var active = gear("在用装备", "1");
        var newActive = gear("新装备", "1");
        var archived = gear("下架装备", "0");
        var id = create("装备体验原题", active.getEquipmentId());
        var update = new PostUpdateRequest();
        update.setTitle("不允许意外覆盖");
        update.setContent("风大时使用旧护具，有一些值得注意的小细节。");
        update.setEquipmentId(archived.getEquipmentId());
        assertThatThrownBy(() -> service.update(author, id, update)).isInstanceOf(BizException.class);
        assertThat(service.detail(id)).containsEntry("title", "装备体验原题").containsEntry("equipmentId", active.getEquipmentId());
        assertThatThrownBy(() -> create("不关联下架装备", archived.getEquipmentId())).isInstanceOf(BizException.class);
        assertThatThrownBy(() -> create("不关联不存在的装备", Long.MAX_VALUE)).isInstanceOf(BizException.class);
        update.setEquipmentId(newActive.getEquipmentId());
        assertThat(service.update(author, id, update).getEquipmentId()).isEqualTo(newActive.getEquipmentId());
    }

    @Test
    void migrationIsAdditiveAndPreservesOldPostAndCommentRows() {
        var ds = new DriverManagerDataSource("jdbc:h2:mem:community-v23-replay;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE", "sa", "");
        var db = new JdbcTemplate(ds);
        db.execute("CREATE TABLE tb_post(post_id BIGINT PRIMARY KEY, create_time TIMESTAMP, title VARCHAR(100))");
        db.execute("CREATE TABLE tb_comment(comment_id BIGINT PRIMARY KEY, content VARCHAR(500))");
        db.update("INSERT INTO tb_post(post_id,title) VALUES(7,'历史帖子')");
        db.update("INSERT INTO tb_comment(comment_id,content) VALUES(41,'原评论')");
        new ResourceDatabasePopulator(new ClassPathResource("db/migration/V23__community_equipment_and_reply_targets.sql")).execute(ds);
        assertThat(db.queryForMap("SELECT title, equipment_id FROM tb_post WHERE post_id=7"))
                .containsEntry("title", "历史帖子").containsEntry("equipment_id", null);
        assertThat(db.queryForMap("SELECT content, reply_to_comment_id FROM tb_comment WHERE comment_id=41"))
                .containsEntry("content", "原评论").containsEntry("reply_to_comment_id", null);
    }

    private SkateEquipment gear(String name, String status) {
        SkateEquipment item = new SkateEquipment();
        item.setEquipmentName(name);
        item.setStatus(status);
        return equipment.saveAndFlush(item);
    }

    private Long create(String title, Long equipmentId) {
        var request = new PostCreateRequest();
        request.setTitle(title);
        request.setContent("滑行了一段路，记录这次练习的真实体验。");
        request.setCategory("装备讨论");
        request.setEquipmentId(equipmentId);
        return service.create(author, request).getPostId();
    }
}
