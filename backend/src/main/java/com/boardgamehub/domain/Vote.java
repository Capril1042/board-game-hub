package com.boardgamehub.domain;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.ConstraintMode;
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
import org.hibernate.generator.EventType;

/**
 * A participant's vote for one game option. Each participant has at most one vote
 * ({@code uq_vote_participant}).
 *
 * <p>Maps the {@code vote} table created by {@code V1__init.sql}. The database owns the primary key
 * and {@code created_at}; {@code updated_at} is set from the database clock on insert and update.
 *
 * <p>Each column is mapped exactly once. The composite foreign keys {@code fk_vote_participant} and
 * {@code fk_vote_game_option} share {@code game_night_id}, so the database rejects a vote whose
 * participant or game option belongs to a different game night. Hibernate does not model those
 * constraints (NO_CONSTRAINT); they are enforced by PostgreSQL.
 */
@Entity
@Table(name = "vote")
public class Vote {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "game_night_id", nullable = false, updatable = false,
            foreignKey = @ForeignKey(ConstraintMode.NO_CONSTRAINT))
    private GameNight gameNight;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "participant_id", nullable = false, updatable = false,
            foreignKey = @ForeignKey(ConstraintMode.NO_CONSTRAINT))
    private Participant participant;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "game_option_id", nullable = false,
            foreignKey = @ForeignKey(ConstraintMode.NO_CONSTRAINT))
    private GameOption gameOption;

    @Generated(event = EventType.INSERT)
    @Column(name = "created_at", nullable = false, insertable = false, updatable = false)
    private Instant createdAt;

    @Generated(event = {EventType.INSERT, EventType.UPDATE}, sql = "now()")
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    /** For JPA only. */
    protected Vote() {
    }

    public Vote(GameNight gameNight, Participant participant, GameOption gameOption) {
        this.gameNight = gameNight;
        this.participant = participant;
        this.gameOption = gameOption;
    }

    /**
     * Changes the voted-for game option.
     *
     * <p>When the change is flushed, the database sets {@code updated_at} to {@code now()}, the start
     * time of the current database transaction, and Hibernate reads the value back. A vote created
     * and changed in the same transaction therefore keeps {@code updated_at} equal to
     * {@code created_at}.
     */
    public void changeGameOption(GameOption gameOption) {
        this.gameOption = gameOption;
    }

    public UUID getId() {
        return id;
    }

    public GameNight getGameNight() {
        return gameNight;
    }

    public Participant getParticipant() {
        return participant;
    }

    public GameOption getGameOption() {
        return gameOption;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }
}
