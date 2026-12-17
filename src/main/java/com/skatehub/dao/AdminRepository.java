package com.skatehub.dao;

import com.skatehub.pojo.Admin;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface AdminRepository extends JpaRepository<Admin, Long> {

    Optional<Admin> findByAccount(String account);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select a from Admin a where a.adminId = :id")
    Optional<Admin> findByIdForUpdate(@Param("id") Long id);
}
