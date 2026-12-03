package com.boardgamehub.db;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.UUID;

import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import com.boardgamehub.domain.GameNight;
import com.boardgamehub.domain.GameOption;
import com.boardgamehub.domain.Participant;
import com.boardgamehub.domain.Vote;
import com.boardgamehub.repository.GameNightRepository;
import com.boardgamehub.repository.GameOptionRepository;
import com.boardgamehub.repository.ParticipantRepository;
import com.boardgamehub.repository.VoteRepository;

/**
 * Verifies the Spring Data repository query methods against the real schema.
 *
 * <p>Rows created in one transaction share the same {@code created_at} ({@code now()} is the
 * transaction start time), so ordering tests insert rows with explicit timestamps via SQL.
 */
class RepositoryTest extends AbstractDatabaseTest {

    private static final OffsetDateTime T1 = OffsetDateTime.of(2026, 1, 1, 18, 0, 0, 0, ZoneOffset.UTC);
    private static final OffsetDateTime T2 = T1.plusMinutes(1);
    private static final OffsetDateTime T3 = T1.plusMinutes(2);

    @Autowired
    GameNightRepository gameNights;

    @Autowired
    ParticipantRepository participants;

    @Autowired
    GameOptionRepository gameOptions;

    @Autowired
    VoteRepository votes;

    @PersistenceContext
    EntityManager entityManager;

    UUID insertParticipantAt(UUID gameNightId, OffsetDateTime createdAt) {
        return jdbc.queryForObject("""
                INSERT INTO participant (game_night_id, display_name, token_hash, created_at)
                VALUES (?, ?, ?, ?) RETURNING id
                """, UUID.class, gameNightId, "Player " + randomSuffix(), randomTokenHash(), createdAt);
    }

    UUID insertGameOptionAt(UUID gameNightId, UUID addedBy, OffsetDateTime createdAt) {
        return jdbc.queryForObject("""
                INSERT INTO game_option (game_night_id, name, added_by, created_at)
                VALUES (?, ?, ?, ?) RETURNING id
                """, UUID.class, gameNightId, "Game " + randomSuffix(), addedBy, createdAt);
    }

    @Test
    @DisplayName("findByShareCode finds the game night, and is empty for an unknown code")
    void findByShareCode() {
        GameNight saved = gameNights.save(new GameNight("Friday games", randomShareCode()));

        assertThat(gameNights.findByShareCode(saved.getShareCode()))
                .get().extracting(GameNight::getId).isEqualTo(saved.getId());
        assertThat(gameNights.findByShareCode(randomShareCode())).isEmpty();
    }

    @Test
    @DisplayName("findByTokenHash finds the participant, and is empty for an unknown hash")
    void findByTokenHash() {
        GameNight gameNight = gameNights.save(new GameNight("Friday games", randomShareCode()));
        Participant saved = participants.save(new Participant(gameNight, "Alice", randomTokenHash()));
        entityManager.flush();
        entityManager.clear();

        assertThat(participants.findByTokenHash(saved.getTokenHash()))
                .get().extracting(Participant::getId).isEqualTo(saved.getId());
        assertThat(participants.findByTokenHash(randomTokenHash())).isEmpty();
    }

    @Test
    @DisplayName("a token hash lookup with a varchar parameter uses the uq_participant_token_hash index")
    void tokenHashLookupUsesIndex() {
        // Disable sequential scans so the plan shows whether the index *can* be used. A String
        // parameter is sent as varchar by the PostgreSQL driver, as Hibernate does for findByTokenHash.
        jdbc.execute("SET LOCAL enable_seqscan = off");

        List<String> plan = jdbc.queryForList(
                "EXPLAIN (COSTS OFF) SELECT id FROM participant WHERE token_hash = ?",
                String.class, randomTokenHash());

        assertThat(String.join("\n", plan)).contains("uq_participant_token_hash");
    }

    @Test
    @DisplayName("findByGameNight_IdOrderByCreatedAtAscIdAsc returns only that night's participants, "
            + "oldest first, ties by id")
    void participantsByGameNightInCreationOrder() {
        UUID gameNight = insertGameNight();
        UUID last = insertParticipantAt(gameNight, T3);
        UUID first = insertParticipantAt(gameNight, T1);
        UUID tiedA = insertParticipantAt(gameNight, T2);
        UUID tiedB = insertParticipantAt(gameNight, T2);
        insertParticipantAt(insertGameNight(), T1);

        List<UUID> ids = participants.findByGameNight_IdOrderByCreatedAtAscIdAsc(gameNight).stream()
                .map(Participant::getId).toList();

        List<UUID> tied = inPostgresUuidOrder(tiedA, tiedB);
        assertThat(ids).containsExactly(first, tied.get(0), tied.get(1), last);
    }

    @Test
    @DisplayName("findByGameNight_IdOrderByCreatedAtAscIdAsc returns only that night's game options, "
            + "oldest first, ties by id")
    void gameOptionsByGameNightInCreationOrder() {
        UUID gameNight = insertGameNight();
        UUID addedBy = insertParticipantAt(gameNight, T1);
        UUID tiedA = insertGameOptionAt(gameNight, addedBy, T2);
        UUID last = insertGameOptionAt(gameNight, addedBy, T3);
        UUID tiedB = insertGameOptionAt(gameNight, addedBy, T2);
        UUID first = insertGameOptionAt(gameNight, addedBy, T1);
        UUID otherNight = insertGameNight();
        insertGameOptionAt(otherNight, insertParticipantAt(otherNight, T1), T1);

        List<UUID> ids = gameOptions.findByGameNight_IdOrderByCreatedAtAscIdAsc(gameNight).stream()
                .map(GameOption::getId).toList();

        List<UUID> tied = inPostgresUuidOrder(tiedA, tiedB);
        assertThat(ids).containsExactly(first, tied.get(0), tied.get(1), last);
    }

    /**
     * PostgreSQL orders uuid values by their unsigned bytes, which matches the lexicographic order of
     * their lowercase string form. ({@link UUID#compareTo} uses signed comparison and can differ.)
     */
    private static List<UUID> inPostgresUuidOrder(UUID a, UUID b) {
        return a.toString().compareTo(b.toString()) <= 0 ? List.of(a, b) : List.of(b, a);
    }

    @Test
    @DisplayName("findByParticipant_Id finds the participant's vote, and is empty when they have not voted")
    void voteByParticipant() {
        GameNight gameNight = gameNights.save(new GameNight("Friday games", randomShareCode()));
        Participant voter = participants.save(new Participant(gameNight, "Alice", randomTokenHash()));
        Participant nonVoter = participants.save(new Participant(gameNight, "Bob", randomTokenHash()));
        GameOption option = gameOptions.save(new GameOption(gameNight, "Catan", voter));
        Vote vote = votes.save(new Vote(gameNight, voter, option));

        assertThat(votes.findByParticipant_Id(voter.getId()))
                .get().extracting(Vote::getId).isEqualTo(vote.getId());
        assertThat(votes.findByParticipant_Id(nonVoter.getId())).isEmpty();
    }

    @Test
    @DisplayName("findByGameNight_Id returns only that night's votes")
    void votesByGameNight() {
        UUID gameNight = insertGameNight();
        UUID alice = insertParticipant(gameNight);
        UUID bob = insertParticipant(gameNight);
        UUID option = insertGameOption(gameNight, alice);
        UUID aliceVote = insertVote(gameNight, alice, option);
        UUID bobVote = insertVote(gameNight, bob, option);
        UUID otherNight = insertGameNight();
        UUID carol = insertParticipant(otherNight);
        insertVote(otherNight, carol, insertGameOption(otherNight, carol));

        List<UUID> ids = votes.findByGameNight_Id(gameNight).stream().map(Vote::getId).toList();

        assertThat(ids).containsExactlyInAnyOrder(aliceVote, bobVote);
    }

    @Test
    @DisplayName("deleting a game night that has participants fails: no cascading deletes")
    void deleteGameNightWithParticipantsFails() {
        GameNight saved = gameNights.save(new GameNight("Friday games", randomShareCode()));
        participants.save(new Participant(saved, "Alice", randomTokenHash()));
        entityManager.flush();
        // Start from a fresh persistence context, as a later request would. (If the participant were
        // still managed, Hibernate itself would refuse the flush before reaching the database.)
        entityManager.clear();
        GameNight gameNight = gameNights.findById(saved.getId()).orElseThrow();

        assertSqlError(() -> {
            gameNights.delete(gameNight);
            gameNights.flush();
        }, FOREIGN_KEY_VIOLATION, "fk_participant_game_night");
    }
}
