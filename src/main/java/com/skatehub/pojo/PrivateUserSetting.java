package com.skatehub.pojo;

import jakarta.persistence.*;
import lombok.Getter;
import lombok.Setter;

@Getter
@Setter
@Entity
@Table(name = "tb_private_user_setting")
public class PrivateUserSetting {

    @Id
    @Column(name = "owner_key", nullable = false)
    private Long ownerKey;

    @Column(nullable = false, length = 20)
    private String allowStrangerMode = "LIMITED";

    @Column(nullable = false, length = 32)
    private String nudgeSuffix = "的滑板";

    @Column(nullable = false)
    private boolean desktopNotify = true;

    @Column(nullable = false)
    private boolean inAppBanner = true;

    @Column(nullable = false)
    private boolean soundEnabled = false;

    @Column(nullable = false, length = 24)
    private String chatTheme = "clean";
}
