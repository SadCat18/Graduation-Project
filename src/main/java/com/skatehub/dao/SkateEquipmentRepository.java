package com.skatehub.dao;

import com.skatehub.pojo.skate.SkateEquipment;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.repository.query.Param;
import jakarta.persistence.LockModeType;

import java.util.Optional;

public interface SkateEquipmentRepository extends JpaRepository<SkateEquipment, Long>, JpaSpecificationExecutor<SkateEquipment> {

    Optional<SkateEquipment> findByEquipmentIdAndStatus(Long equipmentId, String status);
    boolean existsByEquipmentNameIgnoreCaseAndCategoryIgnoreCase(String equipmentName, String category);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select e from SkateEquipment e where e.equipmentId = :id")
    Optional<SkateEquipment> lockByEquipmentId(@Param("id") Long id);

    @Query("select distinct e.category from SkateEquipment e where e.status='1' and e.category is not null and trim(e.category) <> ''")
    java.util.List<String> findPublicCategories();
}
