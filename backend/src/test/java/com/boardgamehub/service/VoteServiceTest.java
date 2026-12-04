package com.boardgamehub.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.doReturn;

import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.transaction.annotation.Transactional;

import com.boardgamehub.repository.VoteRepository;

/**
 * {@link VoteService} against the real schema. {@link VoteRepository} is a spy, so one test can
 * simulate a concurrent first vote; every other test uses the real repository behavior. The spy
 * gives this class its own application context.
 */
@SpringBootTest
@ActiveProfiles("test")
@Transactional
class VoteServiceTest {

    @Autowired
    VoteService voteService;

    @Autowired
    GameNightService gameNightService;

    @Autowired
    GameOptionService gameOptionService;

    @MockitoSpyBean
    VoteRepository votes;

    @Autowired
    JdbcTemplate jdbc;

    private ParticipantSession alice;
    private ParticipantSession bob;
    private UUID catan;
    private UUID azul;

    @BeforeEach
    void createGameNight() {
        alice = gameNightService.createGameNight("Friday games", "Alice");
        bob = gameNightService.addParticipant(alice.shareCode(), "Bob");
        catan = gameOptionService.addGameOption(alice.shareCode(), alice.token(), "Catan").id();
        azul = gameOptionService.addGameOption(alice.shareCode(), alice.token(), "Azul").id();
    }

    /** All votes in the game night with this share code, as rows of id, participant, option and night. */
    private List<Map<String, Object>> votesIn(String shareCode) {
        return jdbc.queryForList("""
                SELECT v.id, v.participant_id, v.game_option_id, v.game_night_id FROM vote v
                JOIN game_night g ON g.id = v.game_night_id WHERE g.share_code = ?
                """, shareCode);
    }

    private Map<String, Object> onlyVoteOf(ParticipantSession participant) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT id, participant_id, game_option_id, game_night_id FROM vote WHERE participant_id = ?",
                participant.participantId());
        assertThat(rows).hasSize(1);
        return rows.getFirst();
    }

    private UUID gameNightId(String shareCode) {
        return jdbc.queryForObject("SELECT id FROM game_night WHERE share_code = ?", UUID.class, shareCode);
    }

    // ---------------------------------------------------------------- casting and changing

    @Test
    @DisplayName("a first vote is stored with the right participant, game option and game night")
    void firstVote() {
        voteService.castVote(alice.shareCode(), alice.token(), catan);

        Map<String, Object> vote = onlyVoteOf(alice);
        assertThat(vote).containsEntry("participant_id", alice.participantId())
                .containsEntry("game_option_id", catan)
                .containsEntry("game_night_id", gameNightId(alice.shareCode()));
        assertThat(voteService.getMyVote(alice.shareCode(), alice.token())).contains(catan);
    }

    @Test
    @DisplayName("a second vote changes the existing vote instead of creating another row")
    void secondVoteChangesExisting() {
        voteService.castVote(alice.shareCode(), alice.token(), catan);
        Object voteId = onlyVoteOf(alice).get("id");

        voteService.castVote(alice.shareCode(), alice.token(), azul);

        Map<String, Object> vote = onlyVoteOf(alice);
        assertThat(vote).containsEntry("id", voteId).containsEntry("game_option_id", azul);
        assertThat(votesIn(alice.shareCode())).hasSize(1);
    }

    @Test
    @DisplayName("a participant can change their vote repeatedly; the same row is kept")
    void changeRepeatedly() {
        voteService.castVote(alice.shareCode(), alice.token(), catan);
        Object voteId = onlyVoteOf(alice).get("id");

        for (UUID option : List.of(azul, catan, azul)) {
            voteService.castVote(alice.shareCode(), alice.token(), option);
            assertThat(onlyVoteOf(alice)).containsEntry("id", voteId).containsEntry("game_option_id", option);
        }
        assertThat(voteService.getMyVote(alice.shareCode(), alice.token())).contains(azul);
    }

    @Test
    @DisplayName("voting again for the same option keeps the single vote unchanged")
    void sameOptionAgain() {
        voteService.castVote(alice.shareCode(), alice.token(), catan);
        Map<String, Object> before = onlyVoteOf(alice);

        voteService.castVote(alice.shareCode(), alice.token(), catan);

        assertThat(onlyVoteOf(alice)).isEqualTo(before);
    }

    @Test
    @DisplayName("two participants can vote for the same game option")
    void twoParticipantsSameOption() {
        voteService.castVote(alice.shareCode(), alice.token(), catan);
        voteService.castVote(alice.shareCode(), bob.token(), catan);

        assertThat(onlyVoteOf(alice)).containsEntry("game_option_id", catan);
        assertThat(onlyVoteOf(bob)).containsEntry("game_option_id", catan);
        assertThat(votesIn(alice.shareCode())).hasSize(2);
    }

    @Test
    @DisplayName("different participants can vote for different game options")
    void differentOptions() {
        voteService.castVote(alice.shareCode(), alice.token(), catan);
        voteService.castVote(alice.shareCode(), bob.token(), azul);

        assertThat(voteService.getMyVote(alice.shareCode(), alice.token())).contains(catan);
        assertThat(voteService.getMyVote(alice.shareCode(), bob.token())).contains(azul);
    }

    @Test
    @DisplayName("getMyVote is empty before the participant votes")
    void noVoteYet() {
        assertThat(voteService.getMyVote(alice.shareCode(), alice.token())).isEmpty();
    }

    // ---------------------------------------------------------------- game option checks

    @Test
    @DisplayName("an unknown or null game option id gives NotFoundException and saves no vote")
    void unknownOption() {
        for (UUID option : Arrays.asList(UUID.randomUUID(), null)) {
            assertThatThrownBy(() -> voteService.castVote(alice.shareCode(), alice.token(), option))
                    .isExactlyInstanceOf(NotFoundException.class)
                    .hasMessage("Game option not found")
                    .extracting(e -> ((NotFoundException) e).resource())
                    .isEqualTo(NotFoundException.Resource.GAME_OPTION);
        }
        assertThat(votesIn(alice.shareCode())).isEmpty();
    }

    @Test
    @DisplayName("an option from another game night gives the same NotFoundException and saves no vote")
    void optionFromAnotherNight() {
        ParticipantSession carol = gameNightService.createGameNight("Saturday games", "Carol");
        UUID otherNightOption = gameOptionService.addGameOption(carol.shareCode(), carol.token(), "Carcassonne").id();

        assertThatThrownBy(() -> voteService.castVote(alice.shareCode(), alice.token(), otherNightOption))
                .isExactlyInstanceOf(NotFoundException.class)
                .hasMessage("Game option not found")
                .extracting(e -> ((NotFoundException) e).resource())
                .isEqualTo(NotFoundException.Resource.GAME_OPTION);

        assertThat(votesIn(alice.shareCode())).isEmpty();
        assertThat(votesIn(carol.shareCode())).isEmpty();
    }

    @Test
    @DisplayName("changing to an option from another game night fails and keeps the existing vote")
    void changeToOptionFromAnotherNight() {
        voteService.castVote(alice.shareCode(), alice.token(), catan);
        ParticipantSession carol = gameNightService.createGameNight("Saturday games", "Carol");
        UUID otherNightOption = gameOptionService.addGameOption(carol.shareCode(), carol.token(), "Carcassonne").id();

        assertThatThrownBy(() -> voteService.castVote(alice.shareCode(), alice.token(), otherNightOption))
                .isExactlyInstanceOf(NotFoundException.class)
                .extracting(e -> ((NotFoundException) e).resource())
                .isEqualTo(NotFoundException.Resource.GAME_OPTION);

        assertThat(onlyVoteOf(alice)).containsEntry("game_option_id", catan);
    }

    // ---------------------------------------------------------------- participant and share code checks

    @Test
    @DisplayName("null, blank, malformed and unknown tokens give the same InvalidParticipantTokenException and save no vote")
    void invalidTokens() {
        for (String token : Arrays.asList(null, "", "   ", "not-a-token", ParticipantTokens.newToken())) {
            assertInvalidToken(alice.shareCode(), token);
        }
        assertThat(votesIn(alice.shareCode())).isEmpty();
    }

    @Test
    @DisplayName("a token from another game night gives the same InvalidParticipantTokenException and saves no vote")
    void tokenFromAnotherNight() {
        ParticipantSession carol = gameNightService.createGameNight("Saturday games", "Carol");

        assertInvalidToken(alice.shareCode(), carol.token());

        assertThat(votesIn(alice.shareCode())).isEmpty();
        assertThat(votesIn(carol.shareCode())).isEmpty();
    }

    @Test
    @DisplayName("an unknown, blank or null share code gives NotFoundException and saves no vote")
    void unknownShareCode() {
        for (String shareCode : Arrays.asList(new ShareCodeGenerator().next(), " ", null)) {
            assertThatThrownBy(() -> voteService.castVote(shareCode, alice.token(), catan))
                    .isInstanceOf(NotFoundException.class)
                    .extracting(e -> ((NotFoundException) e).resource())
                    .isEqualTo(NotFoundException.Resource.GAME_NIGHT);
            assertThatThrownBy(() -> voteService.getMyVote(shareCode, alice.token()))
                    .isInstanceOf(NotFoundException.class)
                    .extracting(e -> ((NotFoundException) e).resource())
                    .isEqualTo(NotFoundException.Resource.GAME_NIGHT);
        }
        assertThat(votesIn(alice.shareCode())).isEmpty();
    }

    // ---------------------------------------------------------------- database protection

    @Test
    @DisplayName("if a concurrent first vote slips past the check, uq_vote_participant rejects it: ConflictException(VOTE_CONFLICT)")
    void databaseRejectsSecondVote() {
        voteService.castVote(alice.shareCode(), alice.token(), catan);
        // Simulate the race: the lookup reports no vote, as if the other request had not committed yet.
        doReturn(Optional.empty()).when(votes).findByParticipant_Id(alice.participantId());

        assertThatThrownBy(() -> voteService.castVote(alice.shareCode(), alice.token(), azul))
                .isInstanceOfSatisfying(ConflictException.class,
                        e -> assertThat(e.reason()).isEqualTo(ConflictException.Reason.VOTE_CONFLICT));
    }

    private void assertInvalidToken(String shareCode, String token) {
        assertThatThrownBy(() -> voteService.castVote(shareCode, token, catan))
                .isExactlyInstanceOf(InvalidParticipantTokenException.class)
                .hasMessage("Invalid participant token");
        assertThatThrownBy(() -> voteService.getMyVote(shareCode, token))
                .isExactlyInstanceOf(InvalidParticipantTokenException.class)
                .hasMessage("Invalid participant token");
    }
}
