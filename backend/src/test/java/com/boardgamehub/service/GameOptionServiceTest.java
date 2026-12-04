package com.boardgamehub.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.Arrays;
import java.util.Locale;
import java.util.Map;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

@SpringBootTest
@ActiveProfiles("test")
@Transactional
class GameOptionServiceTest {

    private static final String EMOJI = "🎲"; // 1 code point, 2 UTF-16 chars

    @Autowired
    GameOptionService gameOptionService;

    @Autowired
    GameNightService gameNightService;

    @Autowired
    JdbcTemplate jdbc;

    private ParticipantSession alice;

    @BeforeEach
    void createGameNight() {
        alice = gameNightService.createGameNight("Friday games", "Alice");
    }

    private long optionCount(String shareCode) {
        return jdbc.queryForObject("""
                SELECT count(*) FROM game_option o JOIN game_night g ON g.id = o.game_night_id
                WHERE g.share_code = ?
                """, Long.class, shareCode);
    }

    @Test
    @DisplayName("addGameOption stores the trimmed name in the caller's game night and returns a summary")
    void addGameOption() {
        GameOptionSummary option = gameOptionService.addGameOption(alice.shareCode(), alice.token(), "  Catan \t");

        assertThat(option.id()).isNotNull();
        assertThat(option.name()).isEqualTo("Catan");
        assertThat(option.addedById()).isEqualTo(alice.participantId());
        assertThat(option.addedByDisplayName()).isEqualTo("Alice");
        assertThat(option.voteCount()).isZero();

        Map<String, Object> row = jdbc.queryForMap("""
                SELECT o.name, o.added_by, g.share_code FROM game_option o
                JOIN game_night g ON g.id = o.game_night_id WHERE o.id = ?
                """, option.id());
        assertThat(row).containsEntry("name", "Catan")
                .containsEntry("added_by", alice.participantId())
                .containsEntry("share_code", alice.shareCode());
    }

    @Test
    @DisplayName("the option is credited to the participant who added it, and the share code is normalized")
    void addedByIsCaller() {
        ParticipantSession bob = gameNightService.addParticipant(alice.shareCode(), "Bob");

        GameOptionSummary option = gameOptionService.addGameOption(
                " " + alice.shareCode().toLowerCase(Locale.ROOT) + " ", bob.token(), "Azul");

        assertThat(option.addedById()).isEqualTo(bob.participantId());
        assertThat(option.addedByDisplayName()).isEqualTo("Bob");
    }

    @Test
    @DisplayName("the summary exposes neither the token nor its hash")
    void summaryHasNoToken() {
        GameOptionSummary option = gameOptionService.addGameOption(alice.shareCode(), alice.token(), "Catan");

        assertThat(option.toString())
                .doesNotContain(alice.token())
                .doesNotContain(ParticipantTokens.hash(alice.token()));
    }

    @Test
    @DisplayName("a name differing only in case gives ConflictException(GAME_OPTION_NAME_TAKEN)")
    void duplicateName() {
        gameOptionService.addGameOption(alice.shareCode(), alice.token(), "Catan");
        ParticipantSession bob = gameNightService.addParticipant(alice.shareCode(), "Bob");

        assertThatThrownBy(() -> gameOptionService.addGameOption(alice.shareCode(), bob.token(), "cATAN"))
                .isInstanceOfSatisfying(ConflictException.class,
                        e -> assertThat(e.reason()).isEqualTo(ConflictException.Reason.GAME_OPTION_NAME_TAKEN));
    }

    @Test
    @DisplayName("the same name in another game night is accepted")
    void sameNameInAnotherNight() {
        gameOptionService.addGameOption(alice.shareCode(), alice.token(), "Catan");
        ParticipantSession other = gameNightService.createGameNight("Saturday games", "Alice");

        assertThat(gameOptionService.addGameOption(other.shareCode(), other.token(), "Catan").name())
                .isEqualTo("Catan");
    }

    @Test
    @DisplayName("null, blank and over-100-character names give InvalidInputException and save nothing")
    void invalidName() {
        for (String name : new String[] {null, "", "  \t", "a".repeat(101), EMOJI.repeat(101)}) {
            assertThatThrownBy(() -> gameOptionService.addGameOption(alice.shareCode(), alice.token(), name))
                    .isInstanceOfSatisfying(InvalidInputException.class,
                            e -> assertThat(e.field()).isEqualTo("name"));
        }
        assertThat(optionCount(alice.shareCode())).isZero();
    }

    @Test
    @DisplayName("a name of exactly 100 four-byte characters is accepted by the service and the database")
    void nameAtLimitInCodePoints() {
        String name = EMOJI.repeat(100);

        GameOptionSummary option = gameOptionService.addGameOption(alice.shareCode(), alice.token(), name);

        assertThat(jdbc.queryForObject("SELECT name FROM game_option WHERE id = ?", String.class, option.id()))
                .isEqualTo(name);
    }

    @Test
    @DisplayName("null, blank, malformed and unknown tokens give the same InvalidParticipantTokenException and save nothing")
    void invalidTokens() {
        for (String token : Arrays.asList(null, "", "   ", "not-a-token", ParticipantTokens.newToken())) {
            assertInvalidToken(alice.shareCode(), token);
        }
        assertThat(optionCount(alice.shareCode())).isZero();
    }

    @Test
    @DisplayName("a token from another game night gives the same InvalidParticipantTokenException and saves nothing")
    void tokenFromAnotherNight() {
        ParticipantSession other = gameNightService.createGameNight("Saturday games", "Carol");

        assertInvalidToken(alice.shareCode(), other.token());

        assertThat(optionCount(alice.shareCode())).isZero();
        assertThat(optionCount(other.shareCode())).isZero();
    }

    @Test
    @DisplayName("an unknown, blank or null share code gives NotFoundException and saves nothing")
    void unknownShareCode() {
        for (String shareCode : Arrays.asList(new ShareCodeGenerator().next(), " ", null)) {
            assertThatThrownBy(() -> gameOptionService.addGameOption(shareCode, alice.token(), "Catan"))
                    .isInstanceOf(NotFoundException.class)
                    .extracting(e -> ((NotFoundException) e).resource())
                    .isEqualTo(NotFoundException.Resource.GAME_NIGHT);
        }
        assertThat(optionCount(alice.shareCode())).isZero();
    }

    private void assertInvalidToken(String shareCode, String token) {
        assertThatThrownBy(() -> gameOptionService.addGameOption(shareCode, token, "Catan"))
                .isExactlyInstanceOf(InvalidParticipantTokenException.class)
                .hasMessage("Invalid participant token");
    }
}
