package com.skatehub.dao;

import com.skatehub.pojo.Activity;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

public interface ActivityRepository extends JpaRepository<Activity, Long>, JpaSpecificationExecutor<Activity> {

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<Activity> findLockedByActivityId(Long activityId);

    long countByUserId(Long userId);

    Page<Activity> findByReviewStatusOrderByCreateTimeDesc(String reviewStatus, Pageable pageable);

    Page<Activity> findByReviewStatusOrReviewStatusIsNullOrderByCreateTimeDesc(String reviewStatus, Pageable pageable);

    List<Activity> findByUserIdOrderByCreateTimeDesc(Long userId);

    List<Activity> findTop20ByUserIdOrderByCreateTimeDesc(Long userId);

    List<Activity> findTop80ByReviewStatusAndActivityStatusInOrderByCreateTimeDesc(
            String reviewStatus,
            List<String> activityStatuses
    );

    long countByCreateTimeBetween(LocalDateTime start, LocalDateTime end);

    List<Activity> findTop10ByOrderBySignNumDescCreateTimeDesc();
}
