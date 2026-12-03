package com.boardgamehub.db;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;

import org.hibernate.Hibernate;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import com.boardgamehub.domain.GameNight;
import com.boardgamehub.domain.GameOption;
import com.boardgamehub.domain.Participant;
import com.boardgamehub.domain.Vote;

/**
 * Verifies the JPA entity mappings against the real schema: round trips, database-generated ids
 * and timestamps, lazy relationships, and that database constraints still apply through JPA.
 *
 * <p>Entities use {@code GenerationType.IDENTITY}, so {@code persist} executes the INSERT
 * immediately; constraint violations therefore surface at {@code persist}, not only at flush.
 */
class EntityMappingTest extends AbstractDatabaseTest {

    @PersistenceContext
    EntityManager entityManager;

    // ---------------------------------------------------------------- helpers

    GameNight persistGameNight() {
        GameNight gameNight = new GameNight("Game night " + randomSuffix(), randomShareCode());
        entityManager.persist(gameNight);
        return gameNight;
    }

    Participant persistParticipant(GameNight gameNight) {
        Participant participant = new Participant(gameNight, "Player " + randomSuffix(), randomTokenHash());
        entityManager.persist(participant);
        return participant;
    }

    GameOption persistGameOption(GameNight gameNight, Participant addedBy) {
        GameOption gameOption = new GameOption(gameNight, "Game " + randomSuffix(), addedBy);
        entityManager.persist(gameOption);
        return gameOption;
    }

    Vote persistVote(GameNight gameNight, Participant participant, GameOption gameOption) {
        Vote vote = new Vote(gameNight, participant, gameOption);
        entityManager.persist(vote);
        return vote;
    }

    Instant dbTimestamp(String table, String column, UUID id) {
        return jdbc.queryForObject(
                "SELECT " + column + " FROM " + table + " WHERE id = ?",
                (rs, rowNum) -> rs.getObject(1, OffsetDateTime.class), id).toInstant();
    }

    // ---------------------------------------------------------------- round trips

    @Nested
    @DisplayName("Round trips")
    class RoundTrips {

        @Test
        @DisplayName("Participant: database-generated id and created_at; all fields reload")
        void participantRoundTrip() {
            GameNight gameNight = persistGameNight();
            String tokenHash = randomTokenHash();
            Participant participant = new Participant(gameNight, "Alice", tokenHash);
            entityManager.persist(participant);
            entityManager.flush();

            assertThat(participant.getId()).isNotNull();
            assertThat(participant.getCreatedAt())
                    .isEqualTo(dbTimestamp("participant", "created_at", participant.getId()));
            entityManager.clear();

            Participant reloaded = entityManager.find(Participant.class, participant.getId());
            assertThat(reloaded.getGameNight().getId()).isEqualTo(gameNight.getId());
            assertThat(reloaded.getDisplayName()).isEqualTo("Alice");
            assertThat(reloaded.getTokenHash()).isEqualTo(tokenHash).hasSize(64);
            assertThat(reloaded.getCreatedAt()).isEqualTo(participant.getCreatedAt());
        }

        @Test
        @DisplayName("GameOption: database-generated id and created_at; all fields reload")
        void gameOptionRoundTrip() {
            GameNight gameNight = persistGameNight();
            Participant addedBy = persistParticipant(gameNight);
            GameOption gameOption = new GameOption(gameNight, "Catan", addedBy);
            entityManager.persist(gameOption);
            entityManager.flush();

            assertThat(gameOption.getId()).isNotNull();
            assertThat(gameOption.getCreatedAt())
                    .isEqualTo(dbTimestamp("game_option", "created_at", gameOption.getId()));
            entityManager.clear();

            GameOption reloaded = entityManager.find(GameOption.class, gameOption.getId());
            assertThat(reloaded.getGameNight().getId()).isEqualTo(gameNight.getId());
            assertThat(reloaded.getName()).isEqualTo("Catan");
            assertThat(reloaded.getAddedBy().getId()).isEqualTo(addedBy.getId());
            assertThat(reloaded.getCreatedAt()).isEqualTo(gameOption.getCreatedAt());
        }

        @Test
        @DisplayName("Vote: database-generated id; created_at = updated_at on insert; all fields reload")
        void voteRoundTrip() {
            GameNight gameNight = persistGameNight();
            Participant participant = persistParticipant(gameNight);
            GameOption gameOption = persistGameOption(gameNight, participant);
            Vote vote = persistVote(gameNight, participant, gameOption);
            entityManager.flush();

            assertThat(vote.getId()).isNotNull();
            assertThat(vote.getCreatedAt()).isEqualTo(dbTimestamp("vote", "created_at", vote.getId()));
            assertThat(vote.getUpdatedAt()).isEqualTo(dbTimestamp("vote", "updated_at", vote.getId()));
            assertThat(vote.getUpdatedAt()).isEqualTo(vote.getCreatedAt());
            entityManager.clear();

            Vote reloaded = entityManager.find(Vote.class, vote.getId());
            assertThat(reloaded.getGameNight().getId()).isEqualTo(gameNight.getId());
            assertThat(reloaded.getParticipant().getId()).isEqualTo(participant.getId());
            assertThat(reloaded.getGameOption().getId()).isEqualTo(gameOption.getId());
            assertThat(reloaded.getCreatedAt()).isEqualTo(vote.getCreatedAt());
            assertThat(reloaded.getUpdatedAt()).isEqualTo(vote.getUpdatedAt());
        }

        @Test
        @DisplayName("relationships are lazy; the related id is available without loading the entity")
        void relationshipsAreLazy() {
            GameNight gameNight = persistGameNight();
            Participant participant = persistParticipant(gameNight);
            entityManager.flush();
            entityManager.clear();

            Participant reloaded = entityManager.find(Participant.class, participant.getId());

            assertThat(Hibernate.isInitialized(reloaded.getGameNight())).isFalse();
            assertThat(reloaded.getGameNight().getId()).isEqualTo(gameNight.getId());
            assertThat(Hibernate.isInitialized(reloaded.getGameNight())).isFalse();
        }
    }

    // ---------------------------------------------------------------- updated_at

    @Nested
    @DisplayName("Vote.updated_at")
    class VoteUpdatedAt {

        @Autowired
        PlatformTransactionManager transactionManager;

        /** Ids of the rows committed by {@link #changeGameOptionRefreshesUpdatedAt()}. */
        private record CommittedVote(
                UUID gameNightId, UUID participantId, UUID firstOptionId, UUID secondOptionId,
                UUID voteId, Instant createdAt) {
        }

        /**
         * {@code now()} is fixed for a whole transaction, so this test commits its insert and its
         * update in separate transactions and deletes its own rows afterwards.
         */
        @Test
        @Transactional(propagation = Propagation.NOT_SUPPORTED)
        @DisplayName("changeGameOption refreshes updated_at from the database clock; created_at is unchanged")
        void changeGameOptionRefreshesUpdatedAt() {
            TransactionTemplate tx = new TransactionTemplate(transactionManager);
            CommittedVote committed = null;
            Throwable testFailure = null;

            try {
                committed = tx.execute(status -> {
                    GameNight gameNight = persistGameNight();
                    Participant participant = persistParticipant(gameNight);
                    GameOption first = persistGameOption(gameNight, participant);
                    GameOption second = persistGameOption(gameNight, participant);
                    Vote vote = persistVote(gameNight, participant, first);
                    return new CommittedVote(gameNight.getId(), participant.getId(), first.getId(),
                            second.getId(), vote.getId(), vote.getCreatedAt());
                });
                CommittedVote rows = committed;

                Vote changed = tx.execute(status -> {
                    Vote vote = entityManager.find(Vote.class, rows.voteId());
                    vote.changeGameOption(entityManager.getReference(GameOption.class, rows.secondOptionId()));
                    entityManager.flush();
                    return vote;
                });

                Instant dbCreatedAt = dbTimestamp("vote", "created_at", rows.voteId());
                Instant dbUpdatedAt = dbTimestamp("vote", "updated_at", rows.voteId());
                UUID dbGameOption = jdbc.queryForObject(
                        "SELECT game_option_id FROM vote WHERE id = ?", UUID.class, rows.voteId());

                assertThat(dbGameOption).isEqualTo(rows.secondOptionId());
                assertThat(dbCreatedAt).isEqualTo(rows.createdAt());
                assertThat(dbUpdatedAt).isAfter(dbCreatedAt);
                assertThat(changed.getUpdatedAt()).isEqualTo(dbUpdatedAt);
            } catch (Throwable failure) {
                testFailure = failure;
                throw failure;
            } finally {
                deleteCommittedRows(committed, testFailure);
            }
        }

        /**
         * Deletes the committed rows, children first. Every delete is attempted. If the test already
         * failed, cleanup errors are attached to that failure as suppressed exceptions instead of
         * replacing it; otherwise the first cleanup error is thrown.
         */
        private void deleteCommittedRows(CommittedVote rows, Throwable testFailure) {
            if (rows == null) {
                return; // the first transaction did not commit, so there is nothing to delete
            }
            RuntimeException cleanupFailure = null;
            List<Map.Entry<String, UUID>> deletes = List.of(
                    Map.entry("DELETE FROM vote WHERE id = ?", rows.voteId()),
                    Map.entry("DELETE FROM game_option WHERE id = ?", rows.secondOptionId()),
                    Map.entry("DELETE FROM game_option WHERE id = ?", rows.firstOptionId()),
                    Map.entry("DELETE FROM participant WHERE id = ?", rows.participantId()),
                    Map.entry("DELETE FROM game_night WHERE id = ?", rows.gameNightId()));
            for (Map.Entry<String, UUID> delete : deletes) {
                try {
                    jdbc.update(delete.getKey(), delete.getValue());
                } catch (RuntimeException e) {
                    if (testFailure != null) {
                        testFailure.addSuppressed(e);
                    } else if (cleanupFailure == null) {
                        cleanupFailure = e;
                    } else {
                        cleanupFailure.addSuppressed(e);
                    }
                }
            }
            if (cleanupFailure != null) {
                throw cleanupFailure;
            }
        }
    }

    // ---------------------------------------------------------------- constraints through JPA

    @Nested
    @DisplayName("Database constraints apply through JPA")
    class ConstraintsThroughJpa {

        @Test
        @DisplayName("a game option added by a participant from another game night is rejected")
        void gameOptionAddedByParticipantFromOtherNight() {
            GameNight gameNight = persistGameNight();
            Participant outsider = persistParticipant(persistGameNight());

            assertSqlError(() -> {
                entityManager.persist(new GameOption(gameNight, "Catan", outsider));
                entityManager.flush();
            }, FOREIGN_KEY_VIOLATION, "fk_game_option_added_by");
        }

        @Test
        @DisplayName("a vote by a participant from another game night is rejected")
        void voteByParticipantFromOtherNight() {
            GameNight gameNight = persistGameNight();
            GameOption gameOption = persistGameOption(gameNight, persistParticipant(gameNight));
            Participant outsider = persistParticipant(persistGameNight());

            assertSqlError(() -> {
                entityManager.persist(new Vote(gameNight, outsider, gameOption));
                entityManager.flush();
            }, FOREIGN_KEY_VIOLATION, "fk_vote_participant");
        }

        @Test
        @DisplayName("a vote for a game option from another game night is rejected")
        void voteForGameOptionFromOtherNight() {
            GameNight gameNight = persistGameNight();
            Participant voter = persistParticipant(gameNight);
            GameNight otherNight = persistGameNight();
            GameOption foreignOption = persistGameOption(otherNight, persistParticipant(otherNight));

            assertSqlError(() -> {
                entityManager.persist(new Vote(gameNight, voter, foreignOption));
                entityManager.flush();
            }, FOREIGN_KEY_VIOLATION, "fk_vote_game_option");
        }

        @Test
        @DisplayName("changing a vote to a game option from another game night is rejected")
        void changeVoteToGameOptionFromOtherNight() {
            GameNight gameNight = persistGameNight();
            Participant voter = persistParticipant(gameNight);
            Vote vote = persistVote(gameNight, voter, persistGameOption(gameNight, voter));
            GameNight otherNight = persistGameNight();
            GameOption foreignOption = persistGameOption(otherNight, persistParticipant(otherNight));

            assertSqlError(() -> {
                vote.changeGameOption(foreignOption);
                entityManager.flush();
            }, FOREIGN_KEY_VIOLATION, "fk_vote_game_option");
        }

        @Test
        @DisplayName("a duplicate share code is rejected")
        void duplicateShareCode() {
            GameNight existing = persistGameNight();

            assertSqlError(() -> {
                entityManager.persist(new GameNight("Another night", existing.getShareCode()));
                entityManager.flush();
            }, UNIQUE_VIOLATION, "uq_game_night_share_code");
        }

        @Test
        @DisplayName("a duplicate token hash is rejected")
        void duplicateTokenHash() {
            Participant existing = persistParticipant(persistGameNight());

            assertSqlError(() -> {
                entityManager.persist(new Participant(persistGameNight(), "Bob", existing.getTokenHash()));
                entityManager.flush();
            }, UNIQUE_VIOLATION, "uq_participant_token_hash");
        }

        @Test
        @DisplayName("a display name differing only in case within a game night is rejected")
        void caseInsensitiveDisplayName() {
            GameNight gameNight = persistGameNight();
            entityManager.persist(new Participant(gameNight, "Alice", randomTokenHash()));

            assertSqlError(() -> {
                entityManager.persist(new Participant(gameNight, "ALICE", randomTokenHash()));
                entityManager.flush();
            }, UNIQUE_VIOLATION, "ux_participant_game_night_display_name_ci");
        }

        @Test
        @DisplayName("a second vote by the same participant is rejected")
        void secondVote() {
            GameNight gameNight = persistGameNight();
            Participant voter = persistParticipant(gameNight);
            persistVote(gameNight, voter, persistGameOption(gameNight, voter));
            GameOption another = persistGameOption(gameNight, voter);

            assertSqlError(() -> {
                entityManager.persist(new Vote(gameNight, voter, another));
                entityManager.flush();
            }, UNIQUE_VIOLATION, "uq_vote_participant");
        }
    }
}
