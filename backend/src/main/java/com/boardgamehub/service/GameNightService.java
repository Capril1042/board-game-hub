package com.boardgamehub.service;

import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.boardgamehub.domain.GameNight;
import com.boardgamehub.domain.GameOption;
import com.boardgamehub.domain.Participant;
import com.boardgamehub.domain.Vote;
import com.boardgamehub.repository.GameNightRepository;
import com.boardgamehub.repository.GameOptionRepository;
import com.boardgamehub.repository.ParticipantRepository;
import com.boardgamehub.repository.VoteRepository;

/**
 * Creating game nights, adding participants to them, and assembling a game night's overview: for a
 * participant ({@link #getOverview}) or for anyone with the share code ({@link #getPublicOverview}).
 *
 * <p>Participants are always added through {@link ParticipantService#join}, so display-name
 * validation, token creation and hashing, and duplicate-name handling exist in one place.
 */
@Service
@Transactional(readOnly = true)
public class GameNightService {

    static final int TITLE_MAX_LENGTH = 100;
    static final int SHARE_CODE_ATTEMPTS = 5;
    static final String SHARE_CODE_UNIQUE_CONSTRAINT = "uq_game_night_share_code";

    private final GameNightRepository gameNights;
    private final ParticipantRepository participants;
    private final GameOptionRepository gameOptions;
    private final VoteRepository votes;
    private final ParticipantService participantService;
    private final ShareCodeGenerator shareCodes;

    GameNightService(GameNightRepository gameNights, ParticipantRepository participants,
            GameOptionRepository gameOptions, VoteRepository votes, ParticipantService participantService,
            ShareCodeGenerator shareCodes) {
        this.gameNights = gameNights;
        this.participants = participants;
        this.gameOptions = gameOptions;
        this.votes = votes;
        this.participantService = participantService;
        this.shareCodes = shareCodes;
    }

    /**
     * Creates a game night and adds its creator as the first participant, in one transaction. If
     * adding the creator fails, the game night is not created either.
     *
     * <p><b>Share codes.</b> A generated code is checked with a read ({@code findByShareCode}); if it
     * is taken, a new code is generated, up to {@value #SHARE_CODE_ATTEMPTS} attempts. Because only
     * reads are retried, no failed write ever aborts the PostgreSQL transaction during the retries.
     * If another transaction commits the same code between the check and this insert, the insert
     * violates {@code uq_game_night_share_code} and PostgreSQL aborts the transaction. No further
     * insert is attempted: the method throws {@link ConflictException} with
     * {@code SHARE_CODE_TAKEN}, the whole transaction rolls back, and the client can retry the
     * request. With about 49.5 bits of randomness per code, this is not expected to happen in practice.
     *
     * @return the creator's session, including their raw participant token (returned only here)
     * @throws InvalidInputException if the title or the creator's display name is invalid; nothing is saved
     * @throws ConflictException with {@code SHARE_CODE_TAKEN} if a concurrent request took the share code
     * @throws IllegalStateException if every generated share code was already taken
     */
    @Transactional
    public ParticipantSession createGameNight(String title, String creatorDisplayName) {
        String validTitle = TextInput.require(title, "title", TITLE_MAX_LENGTH);
        // Validate the creator's name before inserting anything; join() validates it again.
        TextInput.require(creatorDisplayName, "displayName", ParticipantService.DISPLAY_NAME_MAX_LENGTH);

        GameNight gameNight = new GameNight(validTitle, unusedShareCode());
        try {
            gameNights.saveAndFlush(gameNight);
        } catch (DataIntegrityViolationException e) {
            if (ConstraintViolations.constraintName(e).filter(SHARE_CODE_UNIQUE_CONSTRAINT::equals).isPresent()) {
                throw new ConflictException(ConflictException.Reason.SHARE_CODE_TAKEN,
                        "The generated share code was taken by a concurrent request; please retry");
            }
            throw e;
        }
        return participantService.join(gameNight.getShareCode(), creatorDisplayName);
    }

    /**
     * Adds a participant to an existing game night. Delegates to {@link ParticipantService#join}, so
     * the share code is normalized and the same validation and conflict rules apply.
     *
     * @throws InvalidInputException if the display name is invalid
     * @throws NotFoundException if no game night has this share code
     * @throws ConflictException with {@code DISPLAY_NAME_TAKEN} if the name is already used, ignoring case
     */
    @Transactional
    public ParticipantSession addParticipant(String shareCode, String displayName) {
        return participantService.join(shareCode, displayName);
    }

    /**
     * Returns the overview of the game night for the participant identified by the token.
     *
     * <p>Runs five queries in one read-only transaction, however many participants, options and
     * votes there are: two to authenticate ({@link ParticipantService#requireParticipant}: the game
     * night by share code, the participant by token hash), then the participants, the game options
     * and the votes of the night. The game night itself comes from the first of these. Related
     * entities are referenced by id only, so no lazy association is loaded, and the result holds
     * only plain values, so it is complete when the transaction ends.
     *
     * @throws NotFoundException if no game night has this share code
     * @throws InvalidParticipantTokenException if the token is missing, unknown or belongs to another
     *         game night
     */
    public GameNightOverview getOverview(String shareCode, String token) {
        Participant current = participantService.requireParticipant(shareCode, token);
        // Already loaded by requireParticipant's share-code lookup, so this does not query again.
        GameNight gameNight = current.getGameNight();

        OverviewContents contents = assembleOverview(gameNight, current.getId());

        return new GameNightOverview(gameNight.getId(), gameNight.getTitle(), gameNight.getShareCode(),
                gameNight.getCreatedAt(), current.getId(), contents.currentVoteGameOptionId(),
                contents.participants(), contents.gameOptions(), contents.totalVotes(), contents.winners());
    }

    /**
     * Returns the public overview of the game night: anyone with the share code may see it, so no
     * participant token is needed. It has no current participant or current vote, and leaves out the
     * game night's internal id.
     *
     * <p>Runs four queries in one read-only transaction, however many participants, options and votes
     * there are: the game night by share code, then the participants, the game options and the votes
     * of the night. As in {@link #getOverview}, no lazy association is loaded.
     *
     * @throws NotFoundException if no game night has this share code
     */
    public PublicGameNightOverview getPublicOverview(String shareCode) {
        GameNight gameNight = participantService.requireGameNight(shareCode);

        OverviewContents contents = assembleOverview(gameNight, null);

        return new PublicGameNightOverview(gameNight.getTitle(), gameNight.getShareCode(), gameNight.getCreatedAt(),
                contents.participants(), contents.gameOptions(), contents.totalVotes(), contents.winners());
    }

    /** The parts of an overview that both {@link #getOverview} and {@link #getPublicOverview} show. */
    private record OverviewContents(
            List<ParticipantSummary> participants,
            List<GameOptionSummary> gameOptions,
            long totalVotes,
            List<GameOptionSummary> winners,
            UUID currentVoteGameOptionId) {
    }

    /**
     * Loads the game night's participants, game options and votes (three queries) and computes the
     * vote totals and winners.
     *
     * @param currentParticipantId the participant whose vote to report, or {@code null} for none; the
     *        result's {@code currentVoteGameOptionId} is then {@code null}
     */
    private OverviewContents assembleOverview(GameNight gameNight, UUID currentParticipantId) {
        UUID gameNightId = gameNight.getId();

        List<Participant> nightParticipants = participants.findByGameNight_IdOrderByCreatedAtAscIdAsc(gameNightId);
        List<GameOption> nightOptions = gameOptions.findByGameNight_IdOrderByCreatedAtAscIdAsc(gameNightId);
        List<Vote> nightVotes = votes.findByGameNight_Id(gameNightId);

        Map<UUID, String> displayNames = nightParticipants.stream()
                .collect(Collectors.toMap(Participant::getId, Participant::getDisplayName));
        Map<UUID, Long> voteTotals = new HashMap<>();
        UUID currentVote = null;
        for (Vote vote : nightVotes) {
            UUID optionId = vote.getGameOption().getId();
            voteTotals.merge(optionId, 1L, Long::sum);
            if (currentParticipantId != null && vote.getParticipant().getId().equals(currentParticipantId)) {
                currentVote = optionId;
            }
        }

        List<GameOptionSummary> optionSummaries = nightOptions.stream()
                .map(option -> GameOptionSummary.of(option, displayNames.get(option.getAddedBy().getId()),
                        voteTotals.getOrDefault(option.getId(), 0L)))
                .toList();
        long highest = optionSummaries.stream().mapToLong(GameOptionSummary::voteCount).max().orElse(0);
        List<GameOptionSummary> winners = highest == 0 ? List.of()
                : optionSummaries.stream().filter(option -> option.voteCount() == highest).toList();

        return new OverviewContents(nightParticipants.stream().map(ParticipantSummary::from).toList(),
                optionSummaries, nightVotes.size(), winners, currentVote);
    }

    private String unusedShareCode() {
        for (int attempt = 0; attempt < SHARE_CODE_ATTEMPTS; attempt++) {
            String candidate = shareCodes.next();
            if (gameNights.findByShareCode(candidate).isEmpty()) {
                return candidate;
            }
        }
        throw new IllegalStateException(
                "Could not generate an unused share code in " + SHARE_CODE_ATTEMPTS + " attempts");
    }
}
