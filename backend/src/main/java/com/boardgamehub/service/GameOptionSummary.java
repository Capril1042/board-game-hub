package com.boardgamehub.service;

import java.util.UUID;

import com.boardgamehub.domain.GameOption;

/**
 * A game option as other parts of the application see it: who added it and how many votes it has.
 * Never includes participant tokens or their hashes.
 */
public record GameOptionSummary(UUID id, String name, UUID addedById, String addedByDisplayName, long voteCount) {

    /**
     * Builds a summary. Reads only the id of {@code addedBy}, so a lazy reference is not loaded; the
     * caller supplies the display name.
     */
    static GameOptionSummary of(GameOption option, String addedByDisplayName, long voteCount) {
        return new GameOptionSummary(option.getId(), option.getName(), option.getAddedBy().getId(),
                addedByDisplayName, voteCount);
    }
}
