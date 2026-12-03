package com.boardgamehub.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;

import org.hibernate.exception.ConstraintViolationException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import com.boardgamehub.domain.GameNight;
import com.boardgamehub.domain.Participant;
import com.boardgamehub.repository.GameNightRepository;
import com.boardgamehub.repository.ParticipantRepository;

/**
 * Checks that constraint names are read from real PostgreSQL violations. Each test triggers at most
 * one violation, because PostgreSQL aborts the transaction after the first error.
 */
@SpringBootTest
@ActiveProfiles("test")
@Transactional
class ConstraintViolationsTest {

    @Autowired
    GameNightRepository gameNights;

    @Autowired
    ParticipantRepository participants;

    private final ShareCodeGenerator shareCodes = new ShareCodeGenerator();

    @Test
    @DisplayName("a duplicate share code is reported as uq_game_night_share_code")
    void duplicateShareCode() {
        String shareCode = shareCodes.next();
        gameNights.saveAndFlush(new GameNight("Friday games", shareCode));

        DataIntegrityViolationException error = catchThrowableOfType(DataIntegrityViolationException.class,
                () -> gameNights.saveAndFlush(new GameNight("Saturday games", shareCode)));

        assertThat(error).hasCauseInstanceOf(ConstraintViolationException.class);
        assertThat(ConstraintViolations.constraintName(error)).contains("uq_game_night_share_code");
    }

    @Test
    @DisplayName("a display name differing only in case is reported as ux_participant_game_night_display_name_ci")
    void caseInsensitiveDisplayName() {
        GameNight gameNight = gameNights.saveAndFlush(new GameNight("Friday games", shareCodes.next()));
        participants.saveAndFlush(new Participant(gameNight, "Alice", newTokenHash()));

        DataIntegrityViolationException error = catchThrowableOfType(DataIntegrityViolationException.class,
                () -> participants.saveAndFlush(new Participant(gameNight, "ALICE", newTokenHash())));

        assertThat(error).hasCauseInstanceOf(ConstraintViolationException.class);
        assertThat(ConstraintViolations.constraintName(error))
                .contains("ux_participant_game_night_display_name_ci");
    }

    @Test
    @DisplayName("an error without a constraint name gives Optional.empty()")
    void noConstraintName() {
        assertThat(ConstraintViolations.constraintName(new DataIntegrityViolationException("no cause")))
                .isEmpty();

        var withoutName = new ConstraintViolationException("no name", null, (String) null);
        assertThat(ConstraintViolations.constraintName(
                new DataIntegrityViolationException("unnamed", withoutName))).isEmpty();
    }

    private static String newTokenHash() {
        return ParticipantTokens.hash(ParticipantTokens.newToken());
    }
}
