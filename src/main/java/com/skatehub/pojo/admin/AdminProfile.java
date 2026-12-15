package com.skatehub.pojo.admin;

import com.skatehub.pojo.Admin;

public record AdminProfile(Long adminId, String account, String realName, String phone, String avatar) {
    public static AdminProfile from(Admin admin) {
        return new AdminProfile(admin.getAdminId(), admin.getAccount(), admin.getRealName(),
                admin.getPhone(), admin.getAvatar());
    }
}
