package com.skatehub.board;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;

@Data
@Component
@ConfigurationProperties("app.gear-official")
public class OfficialGearFeedProperties {
    private boolean enabled;
    private List<Feed> feeds = new ArrayList<>();

    @Data
    public static class Feed {
        private String key;
        private String url;
        private String allowedHost;
        private Format format = Format.CATALOG_JSON;
    }

    public enum Format { CATALOG_JSON, PRODUCT_JSON_LD }
}
