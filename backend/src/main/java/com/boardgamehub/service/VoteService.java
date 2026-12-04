package com.boardgamehub.service;

import java.util.Optional;
import java.util.UUID;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.boardgamehub.domain.GameOption;
import com.boardgamehub.domain.Participant;
import com.boardgamehub.domain.Vote;
import com.boardgamehub.repository.GameOptionRepository;
import com.boardgamehub.repository.VoteRepository;

/**
 * Casting and changing votes. Each participant has at most one vote, which they can change; votes
 * cannot be withdrawn.
 *
 * <p>The caller is resolved by {@link ParticipantService#requireParticipant}. The chosen game option
 * must belong to the caller's game night; an option from another night is treated exactly like an
 * unknown one, so the error does not reveal that it exists. PostgreSQL remains the final protection:
 * {@code uq_vote_participant} allows one vote per participant, and the composite foreign keys reject
 * a vote that mixes game nights.
 */
@Service
@Transactional(readOnly = true)
public class VoteService {

    static final String ONE_VOTE_PER_PARTICIPANT_CONSTRAINT = "uq_vote_participant";

    private final VoteRepository votes;
    private final GameOptionRepository gameOptions;
    private final ParticipantService participantService;

    public VoteService(VoteRepository votes, GameOptionRepository gameOptions, ParticipantService participantService) {
        this.votes = votes;
        this.gameOptions = gameOptions;
        this.participantService = participantService;
    }

    /**
     * Records the caller's vote for the game option: creates their vote if they have none, otherwise
     * changes it with {@link Vote#changeGameOption}. Voting again for the same option changes nothing.
     *
     * @throws NotFoundException if no game night has this share code, or the game option does not
     *         exist in that game night (including an option that belongs to another game night)
     * @throws InvalidParticipantTokenException if the token is missing, unknown or belongs to another
     *         game night
     * @throws ConflictException with {@code VOTE_CONFLICT} if a concurrent request recorded this
     *         participant's first vote at the same time; the request can be retried
     */
    @Transactional
    public void castVote(String shareCode, String token, UUID gameOptionId) {
        Participant voter = participantService.requireParticipant(shareCode, token);
        GameOption option = findOptionInNight(voter, gameOptionId);

        Optional<Vote> existing = votes.findByParticipant_Id(voter.getId());
        if (existing.isPresent()) {
            existing.get().changeGameOption(option);
            votes.flush(); // write the change now, so any database error surfaces here
            return;
        }
        try {
            votes.saveAndFlush(new Vote(voter.getGameNight(), voter, option));
        } catch (DataIntegrityViolationException e) {
            if (ConstraintViolations.constraintName(e).filter(ONE_VOTE_PER_PARTICIPANT_CONSTRAINT::equals).isPresent()) {
                throw new ConflictException(ConflictException.Reason.VOTE_CONFLICT,
                        "This participant's vote was recorded by a concurrent request; please retry");
            }
            throw e;
        }
    }

    /**
     * Returns the id of the game option the caller voted for, or empty if they have not voted.
     *
     * @throws NotFoundException if no game night has this share code
     * @throws InvalidParticipantTokenException if the token is missing, unknown or belongs to another
     *         game night
     */
    public Optional<UUID> getMyVote(String shareCode, String token) {
        Participant voter = participantService.requireParticipant(shareCode, token);
        return votes.findByParticipant_Id(voter.getId()).map(vote -> vote.getGameOption().getId());
    }

    private GameOption findOptionInNight(Participant voter, UUID gameOptionId) {
        Optional<GameOption> option = gameOptionId == null ? Optional.empty() : gameOptions.findById(gameOptionId);
        return option
                .filter(found -> found.getGameNight().getId().equals(voter.getGameNight().getId()))
                .orElseThrow(() -> new NotFoundException(NotFoundException.Resource.GAME_OPTION, "Game option not found"));
    }
}
