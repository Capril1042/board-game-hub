package com.boardgamehub.api.dto;

import java.util.UUID;

import jakarta.validation.constraints.NotNull;

/**
 * Body of {@code PUT /api/game-nights/{shareCode}/votes}.
 *
 * <p>{@code gameOptionId} is checked here rather than in the service layer: without it the service
 * would report an unknown game option (404), but a missing value is a malformed request (400).
 *
 * @param gameOptionId the game option to vote for
 */
public record CastVoteRequest(@NotNull UUID gameOptionId) {
}
