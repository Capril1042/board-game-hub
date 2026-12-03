package com.boardgamehub.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.Optional;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.transaction.annotation.Transactional;

import com.boardgamehub.domain.GameNight;
import com.boardgamehub.repository.GameNightRepository;

/**
 * Share-code collision handling in {@link GameNightService#createGameNight}. Replaces the code
 * generator with a mock and spies on the repository, so this class runs in its own application
 * context.
 */
@SpringBootTest
@ActiveProfiles("test")
@Transactional
class GameNightShareCodeTest {

    @MockitoBean
    ShareCodeGenerator shareCodes;

    @MockitoSpyBean
    GameNightRepository gameNights;

    @Autowired
    GameNightService gameNightService;

    @Autowired
    JdbcTemplate jdbc;

    private final ShareCodeGenerator realGenerator = new ShareCodeGenerator();

    private String existingShareCode() {
        return gameNights.saveAndFlush(new GameNight("Existing night", realGenerator.next())).getShareCode();
    }

    private long gameNightCount() {
        return jdbc.queryForObject("SELECT count(*) FROM game_night", Long.class);
    }

    @Test
    @DisplayName("a share code that is already taken is skipped and the next generated code is used")
    void retriesTakenCode() {
        String taken = existingShareCode();
        String fresh = realGenerator.next();
        when(shareCodes.next()).thenReturn(taken, fresh);

        ParticipantSession creator = gameNightService.createGameNight("Friday games", "Alice");

        assertThat(creator.shareCode()).isEqualTo(fresh);
        verify(shareCodes, times(2)).next();
    }

    @Test
    @DisplayName("five taken codes in a row give IllegalStateException and save nothing")
    void exhaustsAttempts() {
        String taken = existingShareCode();
        when(shareCodes.next()).thenReturn(taken);
        long before = gameNightCount();

        assertThatThrownBy(() -> gameNightService.createGameNight("Friday games", "Alice"))
                .isInstanceOf(IllegalStateException.class);

        verify(shareCodes, times(GameNightService.SHARE_CODE_ATTEMPTS)).next();
        assertThat(gameNightCount()).isEqualTo(before);
    }

    @Test
    @DisplayName("a code taken between the check and the insert gives ConflictException(SHARE_CODE_TAKEN) without a retry")
    void concurrentCollision() {
        String taken = existingShareCode();
        when(shareCodes.next()).thenReturn(taken);
        // Simulate the race: the pre-check reports the code as free, as if the other transaction
        // had not committed yet, but the row exists when this transaction inserts.
        doReturn(Optional.empty()).when(gameNights).findByShareCode(taken);

        assertThatThrownBy(() -> gameNightService.createGameNight("Friday games", "Alice"))
                .isInstanceOfSatisfying(ConflictException.class,
                        e -> assertThat(e.reason()).isEqualTo(ConflictException.Reason.SHARE_CODE_TAKEN));

        verify(shareCodes, times(1)).next();
    }
}
