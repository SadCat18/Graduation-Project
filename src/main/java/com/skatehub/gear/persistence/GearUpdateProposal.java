package com.skatehub.gear.persistence;

import jakarta.persistence.*;
import java.time.Instant;
import java.time.LocalDate;
import lombok.Getter;
import lombok.Setter;

@Entity
@Table(name = "tb_gear_update_proposal")
@Getter
@Setter
public class GearUpdateProposal {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    private String dedupeKey;
    private String origin;
    private String kind;
    private String status;
    private Long contributorId;
    private String feedKey;
    private String externalKey;
    private String targetProductKey;
    private Long targetEquipmentId;
    private String title;
    @Column(columnDefinition = "text")
    private String details;
    private String sourceUrl;
    private LocalDate observedDate;
    @Column(columnDefinition = "mediumtext")
    private String draftDataset;
    private Instant createdAt;
    private Instant reviewedAt;
    private Long reviewerId;
    private String reviewNote;
    private String publishedCatalogVersion;
    private Long publishedEquipmentId;
    @Column(columnDefinition = "mediumtext")
    private String publishedChanges;
}
