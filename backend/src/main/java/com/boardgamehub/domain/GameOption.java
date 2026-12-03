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
 * A game proposed for a game night.
 *
 * <p>Maps the {@code game_option} table created by {@code V1__init.sql}. The database owns the
 * primary key and {@code created_at}.
 */
@Entity
@Table(name = "game_option")
public class GameOption {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    @Column(name = "id", nullable = false, updatable = false)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "game_night_id", nullable = false, updatable = false,
            foreignKey = @ForeignKey(name = "fk_game_option_game_night"))
    private GameNight gameNight;

    @Column(name = "name", length = 100, nullable = false)
    private String name;

    /**
     * The participant who added this game.
     *
     * <p>The real constraint is the composite {@code fk_game_option_added_by}
     * ({@code (game_night_id, added_by) -> participant (game_night_id, id)}), which also requires the
     * participant to belong to this game night. It is enforced by the database; NO_CONSTRAINT stops
     * Hibernate from modelling a different, single-column foreign key.
     */
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "added_by", nullable = false, updatable = false,
            foreignKey = @ForeignKey(ConstraintMode.NO_CONSTRAINT))
    private Participant addedBy;

    @Generated(event = EventType.INSERT)
    @Column(name = "created_at", nullable = false, insertable = false, updatable = false)
    private Instant createdAt;

    /** For JPA only. */
    protected GameOption() {
    }

    public GameOption(GameNight gameNight, String name, Participant addedBy) {
        this.gameNight = gameNight;
        this.name = name;
        this.addedBy = addedBy;
    }

    public UUID getId() {
        return id;
    }

    public GameNight getGameNight() {
        return gameNight;
    }

    public String getName() {
        return name;
    }

    public Participant getAddedBy() {
        return addedBy;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
