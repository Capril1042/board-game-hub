package com.boardgamehub.service;

import java.util.Objects;

/**
 * The requested game night or game option does not exist (or is not visible to the caller);
 * {@link #resource()} identifies which.
 */
public class NotFoundException extends RuntimeException {

    /** The kind of resource that was not found. */
    public enum Resource {
        /** No game night has the given share code (including a null or blank one). */
        GAME_NIGHT,
        /** The game option does not exist in the caller's game night (including one from another night). */
        GAME_OPTION
    }

    private final Resource resource;

    public NotFoundException(Resource resource, String message) {
        super(message);
        this.resource = Objects.requireNonNull(resource, "resource");
    }

    public Resource resource() {
        return resource;
    }
}
