package com.skatehub.pojo.admin;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record AdminPasswordUpdateRequest(
        @NotBlank(message = "旧密码不能为空") @Size(max = 72, message = "旧密码过长") String oldPassword,
        @NotBlank(message = "新密码不能为空") @Size(min = 12, max = 32, message = "管理员密码长度需在 12 到 32 位之间")
        String newPassword) {}
