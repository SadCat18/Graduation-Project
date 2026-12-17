package com.skatehub.gear.persistence;

import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.*;
import org.springframework.data.repository.query.Param;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Optional;

public interface GearUpdateProposalRepository extends JpaRepository<GearUpdateProposal, Long> {
    Optional<GearUpdateProposal> findByDedupeKey(String dedupeKey);
    Page<GearUpdateProposal> findByContributorIdAndOrigin(Long contributorId, String origin, Pageable page);
    Page<GearUpdateProposal> findByStatus(String status, Pageable page);
    long countByContributorIdAndOriginAndStatus(Long contributorId, String origin, String status);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select g from GearUpdateProposal g where g.id=:id")
    Optional<GearUpdateProposal> lockById(@Param("id") Long id);

    // Use the database uniqueness constraint under concurrent imports/submissions; a replay changes no fields.
    @Modifying
    @Query(value = """
        INSERT INTO tb_gear_update_proposal
            (dedupe_key,origin,kind,status,contributor_id,feed_key,external_key,target_product_key,target_equipment_id,
            title,details,source_url,observed_date,draft_dataset,created_at)
        VALUES (:digest,:origin,:kind,'PENDING',:contributor,:feed,:external,:product,:equipment,
            :title,:details,:url,:observed,:draft,:created)
        ON DUPLICATE KEY UPDATE dedupe_key=dedupe_key
        """, nativeQuery = true)
    int insertPending(@Param("digest") String digest, @Param("origin") String origin, @Param("kind") String kind,
                      @Param("contributor") Long contributor, @Param("feed") String feed, @Param("external") String external,
                      @Param("product") String product, @Param("equipment") Long equipment,
                      @Param("title") String title, @Param("details") String details, @Param("url") String url,
                      @Param("observed") LocalDate observed, @Param("draft") String draft, @Param("created") Instant created);
}
