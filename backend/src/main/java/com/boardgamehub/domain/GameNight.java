package com.boardgamehub.domain;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import org.hibernate.annotations.Generated;
import org.hibernate.generator.EventType;

/**
 * A game night that participants join via its share code.
 *
 * <p>Maps the {@code game_night} table created by {@code V1__init.sql}. The database owns the
 * primary key ({@code DEFAULT gen_random_uuid()}) and {@code created_at} ({@code DEFAULT now()});
 * Hibernate reads both back after insert.
 */
@Entity
@Table(name = "game_night")
public class GameNight {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @Column(name = "title", length = 100, nullable = false)
    private String title;

    @Column(name = "share_code", length = 12, nullable = false, updatable = false)
    private String shareCode;

    @Generated(event = EventType.INSERT)
    @Column(name = "created_at", nullable = false, insertable = false, updatable = false)
    private Instant createdAt;

    /** For JPA only. */
    protected GameNight() {
    }

    public GameNight(String title, String shareCode) {
        this.title = title;
        this.shareCode = shareCode;
    }

    public UUID getId() {
        return id;
    }

    public String getTitle() {
        return title;
    }

    public String getShareCode() {
        return shareCode;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
