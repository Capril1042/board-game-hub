package com.boardgamehub.api.dto;

/**
 * Body of {@code POST /api/game-nights/{shareCode}/participants}. The display name is validated by
 * the service layer, which also rejects one already used in the game night (ignoring case).
 *
 * @param displayName the new participant's display name
 */
public record JoinGameNightRequest(String displayName) {
}
