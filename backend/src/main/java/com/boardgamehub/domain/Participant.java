package com.boardgamehub.domain;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.ForeignKey;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;

import org.hibernate.annotations.Generated;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.generator.EventType;
import org.hibernate.type.SqlTypes;

/**
 * A person taking part in one game night.
 *
 * <p>Maps the {@code participant} table created by {@code V1__init.sql}. The database owns the
 * primary key and {@code created_at}.
 */
@Entity
@Table(name = "participant")
public class Participant {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "game_night_id", nullable = false, updatable = false,
            foreignKey = @ForeignKey(name = "fk_participant_game_night"))
    private GameNight gameNight;

    @Column(name = "display_name", length = 40, nullable = false)
    private String displayName;

    /**
     * SHA-256 hex digest of the participant's access token.
     *
     * <p>The column is {@code CHAR(64)}. Without {@code SqlTypes.CHAR}, Hibernate would expect
     * {@code VARCHAR} and {@code ddl-auto: validate} would reject the column.
     */
    @JdbcTypeCode(SqlTypes.CHAR)
    @Column(name = "token_hash", length = 64, nullable = false, updatable = false)
    private String tokenHash;

    @Generated(event = EventType.INSERT)
    @Column(name = "created_at", nullable = false, insertable = false, updatable = false)
    private Instant createdAt;

    /** For JPA only. */
    protected Participant() {
    }

    public Participant(GameNight gameNight, String displayName, String tokenHash) {
        this.gameNight = gameNight;
        this.displayName = displayName;
        this.tokenHash = tokenHash;
    }

    public UUID getId() {
        return id;
    }

    public GameNight getGameNight() {
        return gameNight;
    }

    public String getDisplayName() {
        return displayName;
    }

    public String getTokenHash() {
        return tokenHash;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
