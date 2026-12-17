package com.skatehub.pojo.post;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonSetter;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Data
public class PostUpdateRequest {

    @NotBlank(message = "标题不能为空")
    @Size(max = 100, message = "标题长度不能超过 100")
    private String title;

    @Size(max = 20000, message = "正文长度不能超过 20000")
    private String content;

    @Size(max = 1000, message = "图片地址总长度不能超过 1000")
    private String images;

    @Size(max = 20, message = "分类长度不能超过 20")
    private String category;

    @Positive(message = "装备编号必须为正数")
    private Long equipmentId;

    @JsonIgnore
    private boolean equipmentIdSpecified;

    // Older clients omit this field. Only an explicit null removes a link.
    @JsonSetter("equipmentId")
    public void setEquipmentId(Long equipmentId) {
        this.equipmentId = equipmentId;
        this.equipmentIdSpecified = true;
    }
}
