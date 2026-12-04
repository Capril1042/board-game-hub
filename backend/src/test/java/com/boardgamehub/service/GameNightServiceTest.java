package com.boardgamehub.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.List;
import java.util.Locale;
import java.util.UUID;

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
class GameNightServiceTest {

    private static final String EMOJI = "🎲"; // 1 code point, 2 UTF-16 chars

    @Autowired
    GameNightService gameNightService;

    @Autowired
    JdbcTemplate jdbc;

    private long gameNightCount() {
        return jdbc.queryForObject("SELECT count(*) FROM game_night", Long.class);
    }

    private List<UUID> participantIds(String shareCode) {
        return jdbc.queryForList("""
                SELECT p.id FROM participant p JOIN game_night g ON g.id = p.game_night_id
                WHERE g.share_code = ?
                """, UUID.class, shareCode);
    }

    // ---------------------------------------------------------------- createGameNight

    @Test
    @DisplayName("createGameNight stores the trimmed title and adds the creator as the only participant")
    void createGameNight() {
        ParticipantSession creator = gameNightService.createGameNight("  Friday games ", " Alice ");

        assertThat(creator.shareCode()).matches("[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{10}");
        assertThat(creator.displayName()).isEqualTo("Alice");
        assertThat(jdbc.queryForObject("SELECT title FROM game_night WHERE share_code = ?", String.class,
                creator.shareCode())).isEqualTo("Friday games");
        assertThat(participantIds(creator.shareCode())).containsExactly(creator.participantId());
    }

    @Test
    @DisplayName("the creator's raw token is returned once; only its SHA-256 hash is stored")
    void creatorTokenStoredAsHash() {
        ParticipantSession creator = gameNightService.createGameNight("Friday games", "Alice");

        assertThat(creator.token()).matches("[A-Za-z0-9_-]{43}");
        String stored = jdbc.queryForObject("SELECT token_hash FROM participant WHERE id = ?", String.class,
                creator.participantId());
        assertThat(stored).isEqualTo(ParticipantTokens.hash(creator.token())).isNotEqualTo(creator.token());
        assertThat(creator.toString()).doesNotContain(creator.token());
    }

    @Test
    @DisplayName("each game night gets its own generated share code")
    void distinctShareCodes() {
        String first = gameNightService.createGameNight("Friday games", "Alice").shareCode();
        String second = gameNightService.createGameNight("Friday games", "Alice").shareCode();

        assertThat(first).isNotEqualTo(second);
    }

    @Test
    @DisplayName("an invalid title gives InvalidInputException and saves nothing")
    void invalidTitle() {
        long before = gameNightCount();

        for (String title : new String[] {null, "  ", "a".repeat(101), EMOJI.repeat(101)}) {
            assertThatThrownBy(() -> gameNightService.createGameNight(title, "Alice"))
                    .isInstanceOfSatisfying(InvalidInputException.class,
                            e -> assertThat(e.field()).isEqualTo("title"));
        }
        assertThat(gameNightCount()).isEqualTo(before);
    }

    @Test
    @DisplayName("a title of exactly 100 four-byte characters is accepted by the service and the database")
    void titleAtLimitInCodePoints() {
        String title = EMOJI.repeat(100);

        String shareCode = gameNightService.createGameNight(title, "Alice").shareCode();

        assertThat(jdbc.queryForObject("SELECT title FROM game_night WHERE share_code = ?", String.class,
                shareCode)).isEqualTo(title);
    }

    @Test
    @DisplayName("an invalid creator display name gives InvalidInputException and saves no game night")
    void invalidCreatorName() {
        long before = gameNightCount();

        for (String name : new String[] {null, "   ", "a".repeat(41)}) {
            assertThatThrownBy(() -> gameNightService.createGameNight("Friday games", name))
                    .isInstanceOfSatisfying(InvalidInputException.class,
                            e -> assertThat(e.field()).isEqualTo("displayName"));
        }
        assertThat(gameNightCount()).isEqualTo(before);
    }

    // ---------------------------------------------------------------- addParticipant

    @Test
    @DisplayName("addParticipant joins with a normalized share code and stores only the token hash")
    void addParticipant() {
        String shareCode = gameNightService.createGameNight("Friday games", "Alice").shareCode();

        ParticipantSession bob = gameNightService.addParticipant(
                " " + shareCode.toLowerCase(Locale.ROOT) + "\t", "  Bob ");

        assertThat(bob.shareCode()).isEqualTo(shareCode);
        assertThat(bob.displayName()).isEqualTo("Bob");
        assertThat(jdbc.queryForObject("SELECT token_hash FROM participant WHERE id = ?", String.class,
                bob.participantId())).isEqualTo(ParticipantTokens.hash(bob.token()));
        assertThat(participantIds(shareCode)).hasSize(2).contains(bob.participantId());
    }

    @Test
    @DisplayName("addParticipant with the creator's name in another case gives ConflictException(DISPLAY_NAME_TAKEN)")
    void addParticipantDuplicateName() {
        String shareCode = gameNightService.createGameNight("Friday games", "Alice").shareCode();

        assertThatThrownBy(() -> gameNightService.addParticipant(shareCode, "aLiCe"))
                .isInstanceOfSatisfying(ConflictException.class,
                        e -> assertThat(e.reason()).isEqualTo(ConflictException.Reason.DISPLAY_NAME_TAKEN));
    }

    @Test
    @DisplayName("addParticipant keeps the participant validation: invalid name and unknown share code")
    void addParticipantValidation() {
        String shareCode = gameNightService.createGameNight("Friday games", "Alice").shareCode();

        assertThatThrownBy(() -> gameNightService.addParticipant(shareCode, "a".repeat(41)))
                .isInstanceOfSatisfying(InvalidInputException.class,
                        e -> assertThat(e.field()).isEqualTo("displayName"));
        assertThatThrownBy(() -> gameNightService.addParticipant(new ShareCodeGenerator().next(), "Bob"))
                .isInstanceOf(NotFoundException.class)
                .extracting(e -> ((NotFoundException) e).resource())
                .isEqualTo(NotFoundException.Resource.GAME_NIGHT);
        assertThat(participantIds(shareCode)).hasSize(1);
    }
}
