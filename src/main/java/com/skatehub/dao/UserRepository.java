package com.skatehub.dao;

import com.skatehub.pojo.User;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDateTime;
import java.util.Optional;

public interface UserRepository extends JpaRepository<User, Long> {

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select u from User u where u.userId = :userId")
    Optional<User> findByIdForUpdate(@Param("userId") Long userId);

    Optional<User> findByUsername(String username);

    Optional<User> findByPhone(String phone);

    Optional<User> findByManagedAdminId(Long adminId);

    Page<User> findByManagedAdminIdIsNull(Pageable pageable);

    long countByManagedAdminIdIsNull();

    long countByManagedAdminIdIsNullAndCreateTimeBetween(LocalDateTime start, LocalDateTime end);
}
