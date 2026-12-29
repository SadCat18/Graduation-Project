package com.skatehub.dao;

import com.skatehub.pojo.PrivateUserSetting;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PrivateUserSettingRepository extends JpaRepository<PrivateUserSetting, Long> {
}
