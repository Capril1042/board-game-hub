package com.boardgamehub.service;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/**
 * Everything a participant sees about a game night: who has joined, the game options with their
 * vote totals, the caller's own vote, and the current winners. Never includes participant tokens,
 * token hashes, or other participants' individual votes.
 *
 * @param gameNightId the game night's id
 * @param title the game night's title
 * @param shareCode the canonical (upper-case) share code
 * @param createdAt when the game night was created
 * @param currentParticipantId the id of the participant who requested the overview
 * @param currentVoteGameOptionId the game option the current participant voted for, or {@code null}
 *        if they have not voted
 * @param participants every participant, oldest first (ties broken by id)
 * @param gameOptions every game option, oldest first (ties broken by id), each with its vote total;
 *        options without votes are included with a total of 0
 * @param totalVotes the number of votes cast in the game night
 * @param winners every game option with the highest vote total, in {@code gameOptions} order;
 *        several when tied, and empty when no votes have been cast yet ({@code totalVotes == 0})
 */
public record GameNightOverview(
        UUID gameNightId,
        String title,
        String shareCode,
        Instant createdAt,
        UUID currentParticipantId,
        UUID currentVoteGameOptionId,
        List<ParticipantSummary> participants,
        List<GameOptionSummary> gameOptions,
        long totalVotes,
        List<GameOptionSummary> winners) {

    public GameNightOverview {
        participants = List.copyOf(participants);
        gameOptions = List.copyOf(gameOptions);
        winners = List.copyOf(winners);
    }

    /** Whether any votes have been cast; when false there is no winner yet. */
    public boolean hasVotes() {
        return totalVotes > 0;
    }
}
