package com.boardgamehub.service;

import java.time.Instant;
import java.util.List;

/**
 * What anyone with the share code sees about a game night, without authenticating: who has joined,
 * the game options with their vote totals, and the current winners.
 *
 * <p>Unlike {@link GameNightOverview}, it has no caller, so it has no current participant or current
 * vote. It also leaves out the game night's internal id: the share code identifies the game night.
 * Never includes participant tokens, token hashes, or individual participants' votes.
 *
 * @param title the game night's title
 * @param shareCode the canonical (upper-case) share code
 * @param createdAt when the game night was created
 * @param participants every participant, oldest first (ties broken by id)
 * @param gameOptions every game option, oldest first (ties broken by id), each with its vote total;
 *        options without votes are included with a total of 0
 * @param totalVotes the number of votes cast in the game night
 * @param winners every game option with the highest vote total, in {@code gameOptions} order;
 *        several when tied, and empty when no votes have been cast yet ({@code totalVotes == 0})
 */
public record PublicGameNightOverview(
        String title,
        String shareCode,
        Instant createdAt,
        List<ParticipantSummary> participants,
        List<GameOptionSummary> gameOptions,
        long totalVotes,
        List<GameOptionSummary> winners) {

    public PublicGameNightOverview {
        participants = List.copyOf(participants);
        gameOptions = List.copyOf(gameOptions);
        winners = List.copyOf(winners);
    }

    /** Whether any votes have been cast; when false there is no winner yet. */
    public boolean hasVotes() {
        return totalVotes > 0;
    }
}
