package com.boardgamehub.api.dto;

import java.time.Instant;
import java.util.List;

import com.boardgamehub.service.PublicGameNightOverview;

/**
 * Body of {@code GET /api/game-nights/{shareCode}}: the public overview anyone with the share code
 * may see. It has no participant tokens, no internal game night id, and no individual votes.
 *
 * @param shareCode the canonical (upper-case) share code
 * @param participants every participant, oldest first
 * @param gameOptions every game option, oldest first, each with its vote total
 * @param totalVotes the number of votes cast
 * @param winners the game options with the highest vote total, in {@code gameOptions} order; several
 *        when tied, and empty when no votes have been cast
 */
public record GameNightOverviewResponse(
        String shareCode,
        String title,
        Instant createdAt,
        List<ParticipantResponse> participants,
        List<GameOptionResponse> gameOptions,
        long totalVotes,
        List<GameOptionResponse> winners) {

    public static GameNightOverviewResponse from(PublicGameNightOverview overview) {
        return new GameNightOverviewResponse(overview.shareCode(), overview.title(), overview.createdAt(),
                overview.participants().stream().map(ParticipantResponse::from).toList(),
                overview.gameOptions().stream().map(GameOptionResponse::from).toList(),
                overview.totalVotes(),
                overview.winners().stream().map(GameOptionResponse::from).toList());
    }
}
