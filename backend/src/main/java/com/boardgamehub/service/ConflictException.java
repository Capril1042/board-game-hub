package com.boardgamehub.service;

/** The request conflicts with existing data; {@link #reason()} identifies the conflict. */
public class ConflictException extends RuntimeException {

    /** The kind of conflict. */
    public enum Reason {
        /** Another participant in the game night already uses this display name (ignoring case). */
        DISPLAY_NAME_TAKEN,
        /** The game night already has a game option with this name (ignoring case). */
        GAME_OPTION_NAME_TAKEN,
        /** A concurrent request already recorded this participant's vote; the request can be retried. */
        VOTE_CONFLICT,
        /** A concurrent request took the generated share code; the request can be retried. */
        SHARE_CODE_TAKEN
    }

    private final Reason reason;

    public ConflictException(Reason reason, String message) {
        super(message);
        this.reason = reason;
    }

    public Reason reason() {
        return reason;
    }
}
