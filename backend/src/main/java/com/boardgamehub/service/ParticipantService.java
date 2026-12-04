package com.boardgamehub.service;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.boardgamehub.domain.GameNight;
import com.boardgamehub.domain.Participant;
import com.boardgamehub.repository.GameNightRepository;
import com.boardgamehub.repository.ParticipantRepository;

/**
 * Joining a game night, and identifying the participant behind a participant token.
 *
 * <p>Callers identify a game night by its share code, which is normalized (trimmed and upper-cased)
 * before lookup. A participant identifies themselves with the raw token returned by
 * {@link #join}; only its SHA-256 hash is stored and looked up.
 */
@Service
@Transactional(readOnly = true)
public class ParticipantService {

    static final int DISPLAY_NAME_MAX_LENGTH = 40;
    static final String DISPLAY_NAME_UNIQUE_INDEX = "ux_participant_game_night_display_name_ci";

    private final GameNightRepository gameNights;
    private final ParticipantRepository participants;

    public ParticipantService(GameNightRepository gameNights, ParticipantRepository participants) {
        this.gameNights = gameNights;
        this.participants = participants;
    }

    /**
     * Adds a participant to the game night and returns their session, including the raw token. The
     * token is returned only here and is never stored.
     *
     * @throws InvalidInputException if the display name is missing, blank or longer than 40 characters
     * @throws NotFoundException if no game night has this share code
     * @throws ConflictException with {@code DISPLAY_NAME_TAKEN} if another participant in the game
     *         night already uses the name, ignoring case (enforced by PostgreSQL)
     */
    @Transactional
    public ParticipantSession join(String shareCode, String displayName) {
        String name = TextInput.require(displayName, "displayName", DISPLAY_NAME_MAX_LENGTH);
        GameNight gameNight = requireGameNight(shareCode);

        String token = ParticipantTokens.newToken();
        Participant participant = new Participant(gameNight, name, ParticipantTokens.hash(token));
        try {
            participants.saveAndFlush(participant);
        } catch (DataIntegrityViolationException e) {
            if (ConstraintViolations.constraintName(e).filter(DISPLAY_NAME_UNIQUE_INDEX::equals).isPresent()) {
                throw new ConflictException(ConflictException.Reason.DISPLAY_NAME_TAKEN,
                        "Display name is already taken in this game night");
            }
            throw e;
        }
        return new ParticipantSession(gameNight.getShareCode(), participant.getId(), participant.getDisplayName(), token);
    }

    /**
     * Returns the participant identified by the token, so a returning client can restore its session.
     *
     * @throws NotFoundException if no game night has this share code
     * @throws InvalidParticipantTokenException if the token is missing, unknown or belongs to another
     *         game night
     */
    public ParticipantSummary getCurrentParticipant(String shareCode, String token) {
        return ParticipantSummary.from(requireParticipant(shareCode, token));
    }

    /**
     * Returns the participant identified by the token, checking that they belong to the game night
     * with this share code. A missing, unknown or other-night token gives the same exception, so the
     * caller cannot tell which case occurred.
     */
    Participant requireParticipant(String shareCode, String token) {
        GameNight gameNight = requireGameNight(shareCode);
        if (token == null || token.isBlank()) {
            throw new InvalidParticipantTokenException();
        }
        return participants.findByTokenHash(ParticipantTokens.hash(token))
                .filter(participant -> participant.getGameNight().getId().equals(gameNight.getId()))
                .orElseThrow(InvalidParticipantTokenException::new);
    }

    /**
     * Returns the game night with this share code, after normalizing it (trimmed and upper-cased).
     * Checks no token, so callers use it only for data anyone with the share code may see.
     *
     * @throws NotFoundException if the share code is null, blank or unknown
     */
    GameNight requireGameNight(String shareCode) {
        String normalized = ShareCodeGenerator.normalize(shareCode);
        if (normalized == null || normalized.isEmpty()) {
            throw new NotFoundException(NotFoundException.Resource.GAME_NIGHT, "Game night not found");
        }
        return gameNights.findByShareCode(normalized)
                .orElseThrow(() -> new NotFoundException(NotFoundException.Resource.GAME_NIGHT, "Game night not found"));
    }
}
