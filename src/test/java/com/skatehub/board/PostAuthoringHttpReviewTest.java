package com.skatehub.board;

import com.fasterxml.jackson.databind.JsonNode;
import com.skatehub.SkateHubApplication;
import com.skatehub.dao.PostRepository;
import com.skatehub.dao.UserRepository;
import com.skatehub.pojo.User;
import com.skatehub.pojo.ai.AiRequest;
import com.skatehub.pojo.ai.AiResponse;
import com.skatehub.service.ai.AiGatewayService;
import com.skatehub.util.JwtTokenService;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/** Real loopback HTTP, auth and H2 records; only the upstream AI is replaced. */
@SpringBootTest(classes = SkateHubApplication.class, webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = {"spring.config.location=classpath:t07-http.properties", "server.port=0",
        "spring.datasource.url=jdbc:h2:mem:post-authoring-http-review;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE"})
@Import(BoardT07HttpIntegrationTest.T07Bootstrap.class)
class PostAuthoringHttpReviewTest {
    @Autowired TestRestTemplate http;
    @Autowired PostRepository posts;
    @Autowired UserRepository users;
    @Autowired JwtTokenService jwt;
    @MockBean AiGatewayService gateway;

    private User fixture(String suffix) {
        User user = new User();
        user.setUsername("local_author_" + suffix);
        user.setPhone("139000097" + suffix);
        user.setPassword("NO_LOGIN_LOCAL_FIXTURE");
        user.setStatus("0");
        return users.saveAndFlush(user);
    }
    private String token(User user) {
        return jwt.createToken(user.getUserId(), "USER", user.getUsername(), user.getTokenVersion());
    }
    private JsonNode call(HttpMethod method, String path, String token, Object payload) {
        HttpHeaders headers = new HttpHeaders();
        if (token != null) headers.setBearerAuth(token);
        if (payload != null) headers.setContentType(MediaType.APPLICATION_JSON);
        return http.exchange(path, method, new HttpEntity<>(payload, headers), JsonNode.class).getBody();
    }

    @Test void polishAllowsRealTitleOnlyAndDropsInventedFieldsAndUnknownCategories() {
        String actor = token(fixture("01"));
        when(gateway.chat(any())).thenReturn(AiResponse.builder().content("""
            {"title":"低速练习记录","content":"今天在新广场滑了 8 小时。","category":"编造地点",
             "summary":"低速练习","riskTips":["检查路面"]}
            """).build());
        JsonNode response = call(HttpMethod.POST, "/api/ai/post-polish", actor,
            Map.of("title", "低速练习", "content", "", "category", "文化"));
        assertThat(response.path("code").asInt()).isEqualTo(200);
        JsonNode data = response.path("data");
        assertThat(data.path("title").asText()).isEqualTo("低速练习记录");
        assertThat(data.has("content")).isFalse();
        assertThat(data.has("category")).isFalse();
        assertThat(data.path("riskTips").get(0).asText()).isEqualTo("检查路面");
        var sent = ArgumentCaptor.forClass(AiRequest.class);
        verify(gateway).chat(sent.capture());
        assertThat(sent.getValue().getUserPrompt()).contains("低速练习", "作者原分类：\n文化", "未填写，不补写")
            .doesNotContain("请根据标题补全", "未命名滑板帖子");
    }

    @Test void acceptedPartialResponsesCannotAddNumberOrLinkAndEmptySourceDoesNotCallGateway() {
        String actor = token(fixture("02"));
        JsonNode noText = call(HttpMethod.POST, "/api/ai/post-polish", actor, Map.of("title", " ", "category", "技巧交流"));
        assertThat(noText.path("code").asInt()).isNotEqualTo(200);
        verify(gateway, never()).chat(any());
        when(gateway.chat(any())).thenReturn(AiResponse.builder().content("""
            {"title":"不得补出的标题","content":"练了 99 次：https://example.invalid/ 错误链接。","category":"训练计划"}
            """).build());
        JsonNode result = call(HttpMethod.POST, "/api/ai/post-polish", actor,
            Map.of("content", "今天练了 5 次脚刹。", "category", "技巧交流"));
        assertThat(result.path("code").asInt()).isEqualTo(200);
        assertThat(result.path("data").has("title")).isFalse();
        assertThat(result.path("data").has("content")).isFalse();
        assertThat(result.path("data").path("category").asText()).isEqualTo("训练计划");
    }

    @Test void realSaveAndPublicReadPreserveOnlyPostFieldsAndExistingLegacyDetailsOnEdit() {
        String owner = token(fixture("03"));
        String other = token(fixture("04"));
        var shortDraft = call(HttpMethod.POST, "/api/posts", owner, Map.of("title", "空正文", "content", ""));
        assertThat(shortDraft.path("message").asText()).contains("内容过短");
        var created = call(HttpMethod.POST, "/api/posts", owner, Map.of("title", "真实示例标题", "content", "创作示例的真实正文记录",
            "category", "技巧", "images", "/upload/example.png", "summary", "不能发布的建议", "riskTips", new String[] {"仅参考"}));
        assertThat(created.path("code").asInt()).as(created.toPrettyString()).isEqualTo(200);
        long id = created.path("data").path("postId").asLong();
        assertThat(id).isPositive();
        var row = posts.findById(id).orElseThrow();
        row.setCategory("旧/板场");
        row.setContent("旧短文");
        row.setImages("/upload/example.png, /upload/other.png");
        posts.saveAndFlush(row);
        Map<String, String> changes = Map.of("title", "修改后的标题", "content", "旧短文",
            "category", "旧/板场", "images", "/upload/example.png, /upload/other.png");
        var denied = call(HttpMethod.PUT, "/api/posts/" + id, other, changes);
        assertThat(denied.path("message").asText()).contains("只能编辑自己发布的帖子");
        var saved = call(HttpMethod.PUT, "/api/posts/" + id, owner, changes);
        assertThat(saved.path("code").asInt()).as(saved.toPrettyString()).isEqualTo(200);
        var detail = call(HttpMethod.GET, "/api/public/posts/" + id, null, null).path("data");
        changes.forEach((key, value) -> assertThat(detail.path(key).asText()).isEqualTo(value));
        assertThat(detail.has("summary")).isFalse();
        assertThat(detail.has("riskTips")).isFalse();
        assertThat(call(HttpMethod.PUT, "/api/posts/" + id, owner, Map.of("title", "修改后的标题", "content", "改成短正文", "category", "旧/板场"))
            .path("message").asText()).contains("内容过短");
        assertThat(call(HttpMethod.PUT, "/api/posts/" + id, owner, Map.of("title", "不合法", "category", "改成/另一类"))
            .path("code").asInt()).isNotEqualTo(200);
    }

    @Test void inputLimitsMatchTheStoredColumns() {
        String owner = token(fixture("05"));
        var category = call(HttpMethod.POST, "/api/posts", owner, Map.of("title", "分类超限", "category", "长".repeat(21)));
        var images = call(HttpMethod.POST, "/api/posts", owner, Map.of("title", "图片地址超限", "images", "a".repeat(1001)));
        assertThat(category.path("message").asText()).contains("20");
        assertThat(images.path("message").asText()).contains("1000");
    }
}
