package com.boardgamehub.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;

import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;

import org.hibernate.resource.jdbc.spi.StatementInspector;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

/**
 * {@link GameNightService#getOverview} and {@link GameNightService#getPublicOverview}. A test-only
 * Hibernate {@link StatementInspector} records the SQL, so the query-count tests can prove there are
 * no N+1 queries; it gives this class its own application context.
 */
@SpringBootTest(properties =
        "spring.jpa.properties.hibernate.session_factory.statement_inspector="
                + "com.boardgamehub.service.GameNightOverviewTest$RecordingStatementInspector")
@ActiveProfiles("test")
@Transactional
class GameNightOverviewTest {

    @Autowired
    GameNightService gameNightService;

    @Autowired
    GameOptionService gameOptionService;

    @Autowired
    VoteService voteService;

    @Autowired
    JdbcTemplate jdbc;

    @PersistenceContext
    EntityManager entityManager;

    private ParticipantSession alice;
    private ParticipantSession bob;
    private ParticipantSession carol;
    private GameOptionSummary catan;
    private GameOptionSummary azul;
    private GameOptionSummary root;

    @BeforeEach
    void createGameNight() {
        alice = gameNightService.createGameNight("Friday games", "Alice");
        bob = gameNightService.addParticipant(alice.shareCode(), "Bob");
        carol = gameNightService.addParticipant(alice.shareCode(), "Carol");
        catan = gameOptionService.addGameOption(alice.shareCode(), alice.token(), "Catan");
        azul = gameOptionService.addGameOption(alice.shareCode(), bob.token(), "Azul");
        root = gameOptionService.addGameOption(alice.shareCode(), alice.token(), "Root");
    }

    /**
     * Gives the rows distinct creation times, so the expected order does not depend on ids. (Rows
     * created in one transaction share the same {@code now()}.)
     */
    private void setCreatedAt(String table, UUID id, int minute) {
        jdbc.update("UPDATE " + table + " SET created_at = ? WHERE id = ?",
                OffsetDateTime.of(2026, 1, 1, 18, minute, 0, 0, ZoneOffset.UTC), id);
    }

    private GameNightOverview overviewFor(ParticipantSession participant) {
        return gameNightService.getOverview(participant.shareCode(), participant.token());
    }

    private static List<String> names(List<GameOptionSummary> options) {
        return options.stream().map(GameOptionSummary::name).toList();
    }

    // ---------------------------------------------------------------- contents

    @Test
    @DisplayName("the overview has the game night, participants, options with totals, the caller's vote and the winner")
    void fullOverview() {
        voteService.castVote(alice.shareCode(), alice.token(), catan.id());
        voteService.castVote(alice.shareCode(), bob.token(), catan.id());
        voteService.castVote(alice.shareCode(), carol.token(), azul.id());

        GameNightOverview overview = overviewFor(bob);

        assertThat(overview.gameNightId()).isEqualTo(
                jdbc.queryForObject("SELECT id FROM game_night WHERE share_code = ?", UUID.class, alice.shareCode()));
        assertThat(overview.title()).isEqualTo("Friday games");
        assertThat(overview.shareCode()).isEqualTo(alice.shareCode());
        assertThat(overview.createdAt()).isNotNull();
        assertThat(overview.currentParticipantId()).isEqualTo(bob.participantId());
        assertThat(overview.currentVoteGameOptionId()).isEqualTo(catan.id());
        assertThat(overview.participants()).extracting(ParticipantSummary::id)
                .containsExactlyInAnyOrder(alice.participantId(), bob.participantId(), carol.participantId());

        assertThat(overview.gameOptions()).extracting(GameOptionSummary::name, GameOptionSummary::addedByDisplayName,
                        GameOptionSummary::voteCount)
                .containsExactlyInAnyOrder(
                        org.assertj.core.groups.Tuple.tuple("Catan", "Alice", 2L),
                        org.assertj.core.groups.Tuple.tuple("Azul", "Bob", 1L),
                        org.assertj.core.groups.Tuple.tuple("Root", "Alice", 0L));
        assertThat(overview.totalVotes()).isEqualTo(3);
        assertThat(overview.hasVotes()).isTrue();
        assertThat(names(overview.winners())).containsExactly("Catan");
    }

    @Test
    @DisplayName("each participant sees their own id and vote; a participant who has not voted has no vote")
    void currentParticipantAndVote() {
        voteService.castVote(alice.shareCode(), alice.token(), azul.id());

        GameNightOverview forAlice = overviewFor(alice);
        GameNightOverview forCarol = overviewFor(carol);

        assertThat(forAlice.currentParticipantId()).isEqualTo(alice.participantId());
        assertThat(forAlice.currentVoteGameOptionId()).isEqualTo(azul.id());
        assertThat(forCarol.currentParticipantId()).isEqualTo(carol.participantId());
        assertThat(forCarol.currentVoteGameOptionId()).isNull();
    }

    @Test
    @DisplayName("tied options are all winners, in option order")
    void tiedWinners() {
        setCreatedAt("game_option", catan.id(), 1);
        setCreatedAt("game_option", azul.id(), 2);
        setCreatedAt("game_option", root.id(), 3);
        voteService.castVote(alice.shareCode(), alice.token(), azul.id());
        voteService.castVote(alice.shareCode(), bob.token(), catan.id());

        GameNightOverview overview = overviewFor(alice);

        assertThat(names(overview.winners())).containsExactly("Catan", "Azul");
        assertThat(overview.winners()).allSatisfy(winner -> assertThat(winner.voteCount()).isEqualTo(1));
    }

    @Test
    @DisplayName("with no votes yet, every total is 0 and there is no winner")
    void noVotesYet() {
        GameNightOverview overview = overviewFor(alice);

        assertThat(overview.gameOptions()).hasSize(3).allSatisfy(option -> assertThat(option.voteCount()).isZero());
        assertThat(overview.totalVotes()).isZero();
        assertThat(overview.hasVotes()).isFalse();
        assertThat(overview.winners()).isEmpty();
        assertThat(overview.currentVoteGameOptionId()).isNull();
    }

    @Test
    @DisplayName("with no game options yet, the options and winners are empty")
    void noOptionsYet() {
        ParticipantSession dave = gameNightService.createGameNight("Saturday games", "Dave");

        GameNightOverview overview = overviewFor(dave);

        assertThat(overview.participants()).extracting(ParticipantSummary::displayName).containsExactly("Dave");
        assertThat(overview.gameOptions()).isEmpty();
        assertThat(overview.winners()).isEmpty();
        assertThat(overview.hasVotes()).isFalse();
    }

    @Test
    @DisplayName("participants and game options are ordered oldest first, ties by id, and the order is stable")
    void deterministicOrdering() {
        setCreatedAt("participant", carol.participantId(), 1);
        setCreatedAt("participant", alice.participantId(), 2);
        setCreatedAt("participant", bob.participantId(), 3);
        setCreatedAt("game_option", root.id(), 1);
        setCreatedAt("game_option", catan.id(), 2);
        setCreatedAt("game_option", azul.id(), 3);

        GameNightOverview first = overviewFor(alice);
        GameNightOverview second = overviewFor(bob);

        assertThat(first.participants()).extracting(ParticipantSummary::displayName)
                .containsExactly("Carol", "Alice", "Bob");
        assertThat(names(first.gameOptions())).containsExactly("Root", "Catan", "Azul");
        assertThat(second.participants()).isEqualTo(first.participants());
        assertThat(second.gameOptions()).isEqualTo(first.gameOptions());
    }

    @Test
    @DisplayName("the overview exposes no participant tokens or token hashes")
    void noTokensExposed() {
        voteService.castVote(alice.shareCode(), alice.token(), catan.id());

        String text = overviewFor(alice).toString();

        for (ParticipantSession participant : List.of(alice, bob, carol)) {
            assertThat(text).doesNotContain(participant.token())
                    .doesNotContain(ParticipantTokens.hash(participant.token()));
        }
    }

    // ---------------------------------------------------------------- share code and token checks

    @Test
    @DisplayName("the share code is accepted in any case and with surrounding whitespace")
    void normalizedShareCode() {
        GameNightOverview overview = gameNightService.getOverview(
                "\t " + alice.shareCode().toLowerCase(Locale.ROOT) + "  ", alice.token());

        assertThat(overview.shareCode()).isEqualTo(alice.shareCode());
    }

    @Test
    @DisplayName("an unknown, blank or null share code gives NotFoundException")
    void unknownShareCode() {
        for (String shareCode : Arrays.asList(new ShareCodeGenerator().next(), "", "  ", null)) {
            assertThatThrownBy(() -> gameNightService.getOverview(shareCode, alice.token()))
                    .isExactlyInstanceOf(NotFoundException.class)
                    .extracting(e -> ((NotFoundException) e).resource())
                    .isEqualTo(NotFoundException.Resource.GAME_NIGHT);
        }
    }

    @Test
    @DisplayName("null, blank, malformed, unknown and other-night tokens give the same InvalidParticipantTokenException")
    void invalidTokens() {
        String otherNightToken = gameNightService.createGameNight("Saturday games", "Dave").token();

        for (String token : Arrays.asList(null, "", "   ", "not-a-token", ParticipantTokens.newToken(), otherNightToken)) {
            assertThatThrownBy(() -> gameNightService.getOverview(alice.shareCode(), token))
                    .isExactlyInstanceOf(InvalidParticipantTokenException.class)
                    .hasMessage("Invalid participant token");
        }
    }

    // ---------------------------------------------------------------- query counts

    @Test
    @DisplayName("the overview runs exactly five SELECTs: two to authenticate, then participants, options and votes")
    void overviewQueries() {
        voteService.castVote(alice.shareCode(), alice.token(), catan.id());
        voteService.castVote(alice.shareCode(), bob.token(), azul.id());

        List<String> statements = recordStatements(() -> overviewFor(carol));

        assertThat(statements).hasSize(5).allSatisfy(sql -> assertThat(sql).startsWith("select"));
        assertThat(statements).filteredOn(sql -> sql.contains(" from game_night ")).hasSize(1);
        assertThat(statements).filteredOn(sql -> sql.contains(" from participant ") && sql.contains("token_hash=?"))
                .hasSize(1);
        assertThat(statements).filteredOn(sql -> sql.contains(" from participant ") && sql.contains("game_night_id=?"))
                .hasSize(1);
        assertThat(statements).filteredOn(sql -> sql.contains(" from game_option ")).hasSize(1);
        assertThat(statements).filteredOn(sql -> sql.contains(" from vote ")).hasSize(1);
    }

    @Test
    @DisplayName("the number of queries does not grow with participants, options and votes (no N+1)")
    void noNPlusOne() {
        ParticipantSession small = gameNightService.createGameNight("Small night", "Solo");
        int smallCount = recordStatements(() -> overviewFor(small)).size();

        for (int i = 0; i < 10; i++) {
            ParticipantSession player = gameNightService.addParticipant(alice.shareCode(), "Player " + i);
            GameOptionSummary option = gameOptionService.addGameOption(alice.shareCode(), player.token(), "Game " + i);
            voteService.castVote(alice.shareCode(), player.token(), option.id());
        }
        List<String> largeStatements = recordStatements(() -> overviewFor(alice));
        GameNightOverview large = overviewFor(alice);

        assertThat(large.participants()).hasSize(13);
        assertThat(large.gameOptions()).hasSize(13);
        assertThat(large.totalVotes()).isEqualTo(10);
        assertThat(smallCount).isEqualTo(5);
        assertThat(largeStatements).hasSize(5);
    }

    @Test
    @DisplayName("voting again for the same option sends no UPDATE; changing the option sends one")
    void sameVoteSendsNoUpdate() {
        voteService.castVote(alice.shareCode(), alice.token(), catan.id());

        List<String> repeat = recordStatements(() -> voteService.castVote(alice.shareCode(), alice.token(), catan.id()));
        List<String> change = recordStatements(() -> voteService.castVote(alice.shareCode(), alice.token(), azul.id()));

        assertThat(repeat).noneMatch(sql -> sql.startsWith("update"));
        assertThat(change).filteredOn(sql -> sql.startsWith("update vote")).hasSize(1);
    }

    // ---------------------------------------------------------------- public overview

    @Test
    @DisplayName("the public overview has the game night, participants, options with totals and the winner")
    void publicOverview() {
        voteService.castVote(alice.shareCode(), alice.token(), catan.id());
        voteService.castVote(alice.shareCode(), bob.token(), catan.id());
        voteService.castVote(alice.shareCode(), carol.token(), azul.id());

        PublicGameNightOverview overview = gameNightService.getPublicOverview(alice.shareCode());

        assertThat(overview.title()).isEqualTo("Friday games");
        assertThat(overview.shareCode()).isEqualTo(alice.shareCode());
        assertThat(overview.createdAt()).isNotNull();
        assertThat(overview.participants()).extracting(ParticipantSummary::id)
                .containsExactlyInAnyOrder(alice.participantId(), bob.participantId(), carol.participantId());
        assertThat(overview.gameOptions()).extracting(GameOptionSummary::name, GameOptionSummary::addedByDisplayName,
                        GameOptionSummary::voteCount)
                .containsExactlyInAnyOrder(
                        org.assertj.core.groups.Tuple.tuple("Catan", "Alice", 2L),
                        org.assertj.core.groups.Tuple.tuple("Azul", "Bob", 1L),
                        org.assertj.core.groups.Tuple.tuple("Root", "Alice", 0L));
        assertThat(overview.totalVotes()).isEqualTo(3);
        assertThat(overview.hasVotes()).isTrue();
        assertThat(names(overview.winners())).containsExactly("Catan");
    }

    @Test
    @DisplayName("the public overview shows the same shared data, in the same order, as a participant's overview")
    void publicOverviewMatchesParticipantOverview() {
        setCreatedAt("participant", carol.participantId(), 1);
        setCreatedAt("participant", alice.participantId(), 2);
        setCreatedAt("participant", bob.participantId(), 3);
        setCreatedAt("game_option", root.id(), 1);
        setCreatedAt("game_option", catan.id(), 2);
        setCreatedAt("game_option", azul.id(), 3);
        voteService.castVote(alice.shareCode(), alice.token(), azul.id());
        voteService.castVote(alice.shareCode(), bob.token(), root.id());

        PublicGameNightOverview open = gameNightService.getPublicOverview(alice.shareCode());
        GameNightOverview forAlice = overviewFor(alice);

        assertThat(open.participants()).extracting(ParticipantSummary::displayName)
                .containsExactly("Carol", "Alice", "Bob");
        assertThat(open.title()).isEqualTo(forAlice.title());
        assertThat(open.shareCode()).isEqualTo(forAlice.shareCode());
        assertThat(open.createdAt()).isEqualTo(forAlice.createdAt());
        assertThat(open.participants()).isEqualTo(forAlice.participants());
        assertThat(open.gameOptions()).isEqualTo(forAlice.gameOptions());
        assertThat(open.totalVotes()).isEqualTo(forAlice.totalVotes());
        assertThat(names(open.winners())).containsExactly("Root", "Azul");
        assertThat(open.winners()).isEqualTo(forAlice.winners());
    }

    @Test
    @DisplayName("with no votes yet, the public overview has every total 0 and no winner")
    void publicOverviewNoVotesYet() {
        PublicGameNightOverview overview = gameNightService.getPublicOverview(alice.shareCode());

        assertThat(overview.gameOptions()).hasSize(3).allSatisfy(option -> assertThat(option.voteCount()).isZero());
        assertThat(overview.totalVotes()).isZero();
        assertThat(overview.hasVotes()).isFalse();
        assertThat(overview.winners()).isEmpty();
    }

    @Test
    @DisplayName("the public overview has no current participant, current vote or game night id")
    void publicOverviewHasNoCallerOrInternalId() {
        assertThat(PublicGameNightOverview.class.getRecordComponents())
                .extracting(java.lang.reflect.RecordComponent::getName)
                .containsExactly("title", "shareCode", "createdAt", "participants", "gameOptions", "totalVotes",
                        "winners");

        voteService.castVote(alice.shareCode(), alice.token(), catan.id());
        UUID gameNightId = jdbc.queryForObject("SELECT id FROM game_night WHERE share_code = ?", UUID.class,
                alice.shareCode());

        assertThat(gameNightService.getPublicOverview(alice.shareCode()).toString())
                .doesNotContain(gameNightId.toString());
    }

    @Test
    @DisplayName("the public overview exposes no participant tokens or token hashes")
    void publicOverviewNoTokensExposed() {
        voteService.castVote(alice.shareCode(), alice.token(), catan.id());

        String text = gameNightService.getPublicOverview(alice.shareCode()).toString();

        for (ParticipantSession participant : List.of(alice, bob, carol)) {
            assertThat(text).doesNotContain(participant.token())
                    .doesNotContain(ParticipantTokens.hash(participant.token()));
        }
    }

    @Test
    @DisplayName("the public overview accepts the share code in any case and with surrounding whitespace")
    void publicOverviewNormalizedShareCode() {
        PublicGameNightOverview overview = gameNightService.getPublicOverview(
                "\t " + alice.shareCode().toLowerCase(Locale.ROOT) + "  ");

        assertThat(overview.shareCode()).isEqualTo(alice.shareCode());
        assertThat(overview.title()).isEqualTo("Friday games");
    }

    @Test
    @DisplayName("an unknown, blank or null share code gives NotFoundException for the public overview")
    void publicOverviewUnknownShareCode() {
        for (String shareCode : Arrays.asList(new ShareCodeGenerator().next(), "", "  ", null)) {
            assertThatThrownBy(() -> gameNightService.getPublicOverview(shareCode))
                    .isExactlyInstanceOf(NotFoundException.class)
                    .hasMessage("Game night not found")
                    .extracting(e -> ((NotFoundException) e).resource())
                    .isEqualTo(NotFoundException.Resource.GAME_NIGHT);
        }
    }

    @Test
    @DisplayName("the public overview runs exactly four SELECTs: the game night, participants, options and votes")
    void publicOverviewQueries() {
        voteService.castVote(alice.shareCode(), alice.token(), catan.id());
        voteService.castVote(alice.shareCode(), bob.token(), azul.id());

        List<String> statements = recordStatements(() -> gameNightService.getPublicOverview(alice.shareCode()));

        assertThat(statements).hasSize(4).allSatisfy(sql -> assertThat(sql).startsWith("select"));
        assertThat(statements).filteredOn(sql -> sql.contains(" from game_night ")).hasSize(1);
        assertThat(statements).filteredOn(sql -> sql.contains(" from participant ")).hasSize(1)
                .allSatisfy(sql -> assertThat(sql).contains("game_night_id=?").doesNotContain("token_hash=?"));
        assertThat(statements).filteredOn(sql -> sql.contains(" from game_option ")).hasSize(1);
        assertThat(statements).filteredOn(sql -> sql.contains(" from vote ")).hasSize(1);
    }

    @Test
    @DisplayName("the public overview's query count does not grow with participants, options and votes (no N+1)")
    void publicOverviewNoNPlusOne() {
        ParticipantSession small = gameNightService.createGameNight("Small night", "Solo");
        int smallCount = recordStatements(() -> gameNightService.getPublicOverview(small.shareCode())).size();

        for (int i = 0; i < 10; i++) {
            ParticipantSession player = gameNightService.addParticipant(alice.shareCode(), "Player " + i);
            GameOptionSummary option = gameOptionService.addGameOption(alice.shareCode(), player.token(), "Game " + i);
            voteService.castVote(alice.shareCode(), player.token(), option.id());
        }
        List<String> largeStatements = recordStatements(() -> gameNightService.getPublicOverview(alice.shareCode()));
        PublicGameNightOverview large = gameNightService.getPublicOverview(alice.shareCode());

        assertThat(large.participants()).hasSize(13);
        assertThat(large.gameOptions()).hasSize(13);
        assertThat(large.totalVotes()).isEqualTo(10);
        assertThat(smallCount).isEqualTo(4);
        assertThat(largeStatements).hasSize(4);
    }

    /**
     * Writes and detaches everything from setup, as if the action ran in a new request, then returns
     * the SQL the action prepares, in lower case.
     */
    private List<String> recordStatements(Runnable action) {
        entityManager.flush();
        entityManager.clear();
        RecordingStatementInspector.STATEMENTS.clear();
        action.run();
        List<String> statements = RecordingStatementInspector.STATEMENTS.stream()
                .map(sql -> sql.toLowerCase(Locale.ROOT)).toList();
        RecordingStatementInspector.STATEMENTS.clear();
        return statements;
    }

    /** Records every SQL statement Hibernate prepares in this test's application context. */
    public static class RecordingStatementInspector implements StatementInspector {

        static final List<String> STATEMENTS = new CopyOnWriteArrayList<>();

        @Override
        public String inspect(String sql) {
            STATEMENTS.add(sql);
            return sql;
        }
    }
}
