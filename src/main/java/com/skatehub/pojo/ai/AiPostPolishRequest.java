package com.skatehub.pojo.ai;

import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class AiPostPolishRequest {

    @Size(max = 100, message = "标题长度不能超过 100")
    private String title;

    @Size(max = 10000, message = "正文长度不能超过 10000")
    private String content;

    @Size(max = 20, message = "分类长度不能超过 20")
    private String category;
}
