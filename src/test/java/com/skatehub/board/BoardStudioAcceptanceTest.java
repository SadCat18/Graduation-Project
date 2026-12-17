package com.skatehub.board;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.skatehub.SkateHubApplication;
import com.skatehub.dao.AdminRepository;
import com.skatehub.dao.UserRepository;
import com.skatehub.pojo.Admin;
import com.skatehub.pojo.User;
import com.skatehub.util.JwtTokenService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

/** Isolated actual HTTP/JWT/Flyway verification, importing repository reference data only. */
@SpringBootTest(classes=SkateHubApplication.class, webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties={"spring.config.location=classpath:t07-http.properties","server.port=0",
                "spring.datasource.url=jdbc:h2:mem:studio-acceptance;MODE=MySQL;DB_CLOSE_DELAY=-1;DATABASE_TO_LOWER=TRUE"})
@Import(BoardT07HttpIntegrationTest.T07Bootstrap.class)
class BoardStudioAcceptanceTest {
    private static final String BOARD="/api/skate/board-assistant";
    private static final String PLANS="/api/user/board-plans";
    private static final String DECK="DECK-001--width-8-25-length-31-95-wheelbase-14-25";
    private static final String BRIDGE="TRUCK-001--size-149-stage-11-standard";
    private static final String WHEEL_54="WHEEL-001--diameter-54-hardness-99a-shape-formula-four-classic";
    @Autowired ObjectMapper json;
    @Autowired TestRestTemplate http;
    @Autowired BoardCatalogService catalog;
    @Autowired UserRepository users;
    @Autowired AdminRepository admins;
    @Autowired JwtTokenService tokens;
    @Autowired PasswordEncoder encoder;

    @Test void realCatalogAndStrictEvaluationCanSaveAndReopenAnOwnedSnapshot() throws Exception {
        JsonNode reference=json.readTree(Files.readString(Path.of("docs/equipment-data/normalized-equipment.reference.v2.json")));
        var result=catalog.importDataset(reference,catalog.catalogVersion(),91L);
        assertThat(result.errors()).isEmpty();
        // The released read-only reference data has older nominal values for
        // these wheels. Apply the existing reviewed candidate only in this H2
        // fixture, never on startup or in production.
        var pilot=json.readTree(Files.readString(Path.of("docs/equipment-data/studio-starter-pilot-20261217.json")));
        assertThat(catalog.importDataset(pilot,catalog.catalogVersion(),91L).errors()).isEmpty();
        JsonNode wheel54=ok(HttpMethod.GET,BOARD+"/variants/"+WHEEL_54,null,null).path("variant").path("specs");
        assertThat(wheel54.path("widthMm").asDouble()).isEqualTo(33.5d);
        assertThat(wheel54.path("contactPatchMm").asDouble()).isEqualTo(16.5d);
        User owner=user("studio_accept_user","13900008134"),other=user("studio_other_user","13900008135");
        String ownerToken=token(owner),otherToken=token(other);
        assertThat(ok(HttpMethod.GET,BOARD+"/catalog?category=TRUCK&keyword=Independent",null,null).path("total").asInt()).isPositive();
        JsonNode bridge=ok(HttpMethod.GET,BOARD+"/variants/"+BRIDGE,null,null);
        assertThat(bridge.path("variant").path("specs").path("axleWidthInch").asDouble()).isEqualTo(8.50d);

        var calc=obj();
        calc.set("demand",obj().putNull("budgetCents").put("purpose","BALANCED").put("preference","UNSURE")
                .put("recommendationType","ASSEMBLY").put("pricingPolicy","KNOWN_PACKAGES"));
        calc.set("selection",obj().put("kind","ASSEMBLY").set("items",json.createArrayNode()
                .add(obj().put("category","DECK").put("variantKey",DECK))
                .add(obj().put("category","TRUCK").put("variantKey","TRUCK-001--size-144-stage-11-standard"))));
        JsonNode evaluation=ok(HttpMethod.POST,BOARD+"/evaluate",calc,null);
        assertThat(evaluation.path("totalCents").isNull()).isTrue();
        assertThat(evaluation.path("budgetDeltaCents").isNull()).isTrue();
        assertThat(evaluation.path("demand").path("pricingPolicy").asText()).isEqualTo("KNOWN_PACKAGES");
        var request=calc.deepCopy().put("name","仅本地的方案").put("expectedCalculationVersion",evaluation.path("calculationVersion").asText());
        JsonNode saved=ok(HttpMethod.POST,PLANS,request,ownerToken);
        assertThat(saved.path("snapshotState").asText()).isEqualTo("DRAFT");
        String key=saved.path("key").asText();
        assertThat(ok(HttpMethod.GET,PLANS+"/"+key,null,ownerToken).path("snapshot").path("key").asText()).isEqualTo(key);
        assertThat(http.exchange(PLANS+"/"+key,HttpMethod.GET,entity(null,otherToken),JsonNode.class).getStatusCode().value()).isEqualTo(404);
        assertThat(http.exchange(PLANS+"/"+key,HttpMethod.GET,entity(null,null),JsonNode.class).getStatusCode().value()).isEqualTo(401);

        var admin = new Admin();
        admin.setAccount("studio_admin");
        admin.setPassword(encoder.encode("Isolated-Studio-Only-2026"));
        admin = admins.saveAndFlush(admin);
        String adminToken = tokens.createToken(admin.getAdminId(), "ADMIN", admin.getAccount(), admin.getTokenVersion());
        assertThat(ok(HttpMethod.GET, PLANS, null, adminToken).path("total").asInt()).isZero();
        assertThat(http.exchange(PLANS+"/"+key,HttpMethod.GET,entity(null,adminToken),JsonNode.class).getStatusCode().value()).isEqualTo(404);
        var adminRequest = request.deepCopy().put("name", "管理员自己的本地方案");
        String adminKey = ok(HttpMethod.POST, PLANS, adminRequest, adminToken).path("key").asText();
        assertThat(adminKey).isNotBlank().isNotEqualTo(key);
        assertThat(ok(HttpMethod.GET, PLANS+"/"+adminKey, null, adminToken).path("snapshot").path("name").asText())
                .isEqualTo("管理员自己的本地方案");
        assertThat(http.exchange(PLANS+"/"+adminKey,HttpMethod.GET,entity(null,ownerToken),JsonNode.class).getStatusCode().value()).isEqualTo(404);
        assertThat(ok(HttpMethod.GET, PLANS, null, ownerToken).path("total").asInt()).isOne();

        var guidance=obj().put("purpose","CRUISE").put("surface","ROUGH").putNull("budgetCents");
        guidance.set("lockedSelection",obj().put("DECK",DECK));
        JsonNode offers=ok(HttpMethod.POST,"/api/skate/board-studio/recommend",guidance,null);
        assertThat(offers.path("alternatives").isArray()).isTrue();
        for(JsonNode offer:offers.path("alternatives")) {
            assertThat(offer.path("selection").path("DECK").asText()).isEqualTo(DECK);
        }

        if (Boolean.getBoolean("board.studio.browser-tests")) {
            Path evidence=Path.of("target/test-evidence/board/STUDIO").toAbsolutePath();
            Files.createDirectories(evidence);
            // Single-process software Chromium cannot create a second page context reliably
            // after WebGL teardown; each view launches a separate browser process.
            for(String view:java.util.List.of("desktop","mobile")) {
                var task=new ProcessBuilder("node","node_modules/@playwright/test/cli.js","test",
                        "-c","playwright.studio-http.config.cjs","-g","real studio "+view);
                Path log=evidence.resolve("browser-"+view+".log");
                task.directory(Path.of("frontend").toAbsolutePath().toFile()); task.redirectErrorStream(true);
                task.redirectOutput(log.toFile());
                task.environment().put("REF_BACKEND",http.getRootUri());
                task.environment().put("REF_EVIDENCE",evidence.toString());
                task.environment().put("REF_DIST",System.getenv().getOrDefault("REF_DIST",
                        Path.of("frontend/dist").toAbsolutePath().toString()));
                task.environment().put("STUDIO_BROWSER_TOKEN",ownerToken);
                var process=task.start();
                try {
                    assertThat(process.waitFor(150,TimeUnit.SECONDS)).as("browser run timed out: "+view).isTrue();
                    assertThat(process.exitValue()).as(log.toString()).isZero();
                } finally { if(process.isAlive())process.destroyForcibly(); }
            }
        }
    }
    private User user(String name,String phone){
        User u=new User();u.setUsername(name);u.setPhone(phone);
        u.setPassword(encoder.encode("Isolated-Studio-Only-2026"));u.setStatus("0");
        return users.saveAndFlush(u);
    }
    private String token(User user){return tokens.createToken(user.getUserId(),"USER",user.getUsername(),user.getTokenVersion());}
    private ObjectNode obj(){return json.createObjectNode();}
    private HttpEntity<JsonNode> entity(JsonNode b,String token){
        HttpHeaders h=new HttpHeaders();h.setContentType(org.springframework.http.MediaType.APPLICATION_JSON);
        if(token!=null)h.setBearerAuth(token);return new HttpEntity<>(b,h);
    }
    private JsonNode ok(HttpMethod m,String path,JsonNode body,String token){
        var r=http.exchange(path,m,entity(body,token),JsonNode.class);
        assertThat(r.getStatusCode().value()).as(path).isEqualTo(200);
        assertThat(r.getBody().path("code").asInt()).as(path).isEqualTo(200);
        return r.getBody().path("data");
    }
}
