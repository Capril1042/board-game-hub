package com.boardgamehub.service;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.boardgamehub.domain.GameOption;
import com.boardgamehub.domain.Participant;
import com.boardgamehub.repository.GameOptionRepository;

/**
 * Adding game options to a game night. Any participant of the night can add one.
 *
 * <p>The game night and the caller are resolved by {@link ParticipantService#requireParticipant},
 * which normalizes the share code and checks that the token belongs to that night. The new option
 * belongs to the caller's game night and is credited to the caller, so the composite foreign key
 * {@code fk_game_option_added_by} always holds.
 */
@Service
@Transactional(readOnly = true)
public class GameOptionService {

    static final int NAME_MAX_LENGTH = 100;
    static final String NAME_UNIQUE_INDEX = "ux_game_option_game_night_name_ci";

    private final GameOptionRepository gameOptions;
    private final ParticipantService participantService;

    public GameOptionService(GameOptionRepository gameOptions, ParticipantService participantService) {
        this.gameOptions = gameOptions;
        this.participantService = participantService;
    }

    /**
     * Adds a game option to the game night, credited to the participant identified by the token.
     *
     * @return the new option, with no votes
     * @throws NotFoundException if no game night has this share code
     * @throws InvalidParticipantTokenException if the token is missing, unknown or belongs to another
     *         game night
     * @throws InvalidInputException if the name is missing, blank or longer than 100 characters
     * @throws ConflictException with {@code GAME_OPTION_NAME_TAKEN} if the game night already has an
     *         option with this name, ignoring case (enforced by PostgreSQL)
     */
    @Transactional
    public GameOptionSummary addGameOption(String shareCode, String token, String name) {
        Participant caller = participantService.requireParticipant(shareCode, token);
        String validName = TextInput.require(name, "name", NAME_MAX_LENGTH);

        GameOption option = new GameOption(caller.getGameNight(), validName, caller);
        try {
            gameOptions.saveAndFlush(option);
        } catch (DataIntegrityViolationException e) {
            if (ConstraintViolations.constraintName(e).filter(NAME_UNIQUE_INDEX::equals).isPresent()) {
                throw new ConflictException(ConflictException.Reason.GAME_OPTION_NAME_TAKEN,
                        "This game night already has a game option with that name");
            }
            throw e;
        }
        return GameOptionSummary.of(option, caller.getDisplayName(), 0);
    }
}
