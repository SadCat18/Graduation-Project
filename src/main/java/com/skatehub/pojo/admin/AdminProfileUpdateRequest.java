package com.skatehub.pojo.admin;

import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public record AdminProfileUpdateRequest(
        @Size(max = 10, message = "真实姓名不能超过 10 个字") String realName,
        @Pattern(regexp = "(?:1[0-9]{10})?", message = "请输入 11 位手机号") String phone,
        @Pattern(regexp = "(?:/upload/images/[0-9]{8}/[0-9a-f]{32}\\.(?:jpe?g|png|gif|webp|bmp))?",
                message = "请使用本站上传的头像") String avatar) {
}
