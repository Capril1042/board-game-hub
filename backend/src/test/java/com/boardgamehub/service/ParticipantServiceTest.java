package com.boardgamehub.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.Locale;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import com.boardgamehub.domain.GameNight;
import com.boardgamehub.repository.GameNightRepository;

@SpringBootTest
@ActiveProfiles("test")
@Transactional
class ParticipantServiceTest {

    @Autowired
    ParticipantService participantService;

    @Autowired
    GameNightRepository gameNights;

    @Autowired
    JdbcTemplate jdbc;

    private final ShareCodeGenerator shareCodes = new ShareCodeGenerator();

    private String shareCode;

    @BeforeEach
    void createGameNight() {
        shareCode = newGameNight();
    }

    private String newGameNight() {
        return gameNights.saveAndFlush(new GameNight("Friday games", shareCodes.next())).getShareCode();
    }

    // ---------------------------------------------------------------- join

    @Test
    @DisplayName("join stores the trimmed name and only the token's SHA-256 hash, and returns the raw token")
    void joinStoresHashOnly() {
        ParticipantSession session = participantService.join(shareCode, "  Alice  ");

        assertThat(session.shareCode()).isEqualTo(shareCode);
        assertThat(session.displayName()).isEqualTo("Alice");
        assertThat(session.token()).matches("[A-Za-z0-9_-]{43}");

        var row = jdbc.queryForMap("SELECT display_name, token_hash FROM participant WHERE id = ?",
                session.participantId());
        assertThat(row.get("display_name")).isEqualTo("Alice");
        assertThat(row.get("token_hash"))
                .isEqualTo(ParticipantTokens.hash(session.token()))
                .isNotEqualTo(session.token());
    }

    @Test
    @DisplayName("join accepts the share code in lower case with surrounding spaces")
    void joinNormalizesShareCode() {
        ParticipantSession session = participantService.join("  " + shareCode.toLowerCase(Locale.ROOT) + " ", "Alice");

        assertThat(session.shareCode()).isEqualTo(shareCode);
    }

    @Test
    @DisplayName("a display name differing only in case gives ConflictException(DISPLAY_NAME_TAKEN)")
    void duplicateDisplayName() {
        participantService.join(shareCode, "Alice");

        assertThatThrownBy(() -> participantService.join(shareCode, "ALICE"))
                .isInstanceOfSatisfying(ConflictException.class,
                        e -> assertThat(e.reason()).isEqualTo(ConflictException.Reason.DISPLAY_NAME_TAKEN));
    }

    @Test
    @DisplayName("the same display name in another game night is accepted")
    void sameNameInAnotherNight() {
        participantService.join(shareCode, "Alice");

        assertThat(participantService.join(newGameNight(), "Alice").displayName()).isEqualTo("Alice");
    }

    @Test
    @DisplayName("an invalid display name gives InvalidInputException and saves nothing")
    void invalidDisplayName() {
        assertThatThrownBy(() -> participantService.join(shareCode, " \t "))
                .isInstanceOfSatisfying(InvalidInputException.class,
                        e -> assertThat(e.field()).isEqualTo("displayName"));
        assertThatThrownBy(() -> participantService.join(shareCode, "a".repeat(41)))
                .isInstanceOf(InvalidInputException.class);

        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM participant p JOIN game_night g ON g.id = p.game_night_id
                WHERE g.share_code = ?
                """, Long.class, shareCode)).isZero();
    }

    @Test
    @DisplayName("an unknown, blank or null share code gives NotFoundException")
    void unknownShareCode() {
        for (String unknown : new String[] {shareCodes.next(), " ", null}) {
            assertThatThrownBy(() -> participantService.join(unknown, "Alice"))
                    .isInstanceOf(NotFoundException.class)
                    .extracting(e -> ((NotFoundException) e).resource())
                    .isEqualTo(NotFoundException.Resource.GAME_NIGHT);
        }
    }

    @Test
    @DisplayName("ParticipantSession.toString() does not expose the token")
    void sessionToStringHidesToken() {
        ParticipantSession session = participantService.join(shareCode, "Alice");

        assertThat(session.toString())
                .doesNotContain(session.token())
                .contains("token=<redacted>", "Alice", shareCode);
    }

    // ---------------------------------------------------------------- tokens

    @Test
    @DisplayName("getCurrentParticipant returns the participant for a valid token")
    void currentParticipant() {
        ParticipantSession session = participantService.join(shareCode, "Alice");

        ParticipantSummary current = participantService.getCurrentParticipant(shareCode.toLowerCase(Locale.ROOT),
                session.token());

        assertThat(current.id()).isEqualTo(session.participantId());
        assertThat(current.displayName()).isEqualTo("Alice");
        assertThat(current.joinedAt()).isNotNull();
    }

    @Test
    @DisplayName("an unknown token gives InvalidParticipantTokenException")
    void unknownToken() {
        participantService.join(shareCode, "Alice");

        assertInvalidToken(ParticipantTokens.newToken());
    }

    @Test
    @DisplayName("a token from another game night gives the same InvalidParticipantTokenException")
    void tokenFromAnotherNight() {
        String otherNightToken = participantService.join(newGameNight(), "Alice").token();

        assertInvalidToken(otherNightToken);
    }

    @Test
    @DisplayName("a blank token gives the same InvalidParticipantTokenException")
    void blankToken() {
        assertInvalidToken("");
        assertInvalidToken("   ");
    }

    @Test
    @DisplayName("a null token gives the same InvalidParticipantTokenException")
    void nullToken() {
        assertInvalidToken(null);
    }

    private void assertInvalidToken(String token) {
        assertThatThrownBy(() -> participantService.getCurrentParticipant(shareCode, token))
                .isExactlyInstanceOf(InvalidParticipantTokenException.class)
                .hasMessage("Invalid participant token");
    }
}
