package com.boardgamehub.api.dto;

/**
 * Body of {@code POST /api/game-nights}. Both values are validated by the service layer (trimmed,
 * not blank, at most 100 and 40 characters), so a missing or invalid value gives
 * {@code INVALID_INPUT} with its property name as the {@code field}.
 *
 * @param title the game night's title
 * @param displayName the creator's display name; the creator becomes the first participant
 */
public record CreateGameNightRequest(String title, String displayName) {
}
