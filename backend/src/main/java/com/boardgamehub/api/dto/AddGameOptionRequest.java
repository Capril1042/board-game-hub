package com.boardgamehub.api.dto;

/**
 * Body of {@code POST /api/game-nights/{shareCode}/games}. The name is validated by the service
 * layer, which also rejects one the game night already has (ignoring case).
 *
 * @param name the game's name
 */
public record AddGameOptionRequest(String name) {
}
