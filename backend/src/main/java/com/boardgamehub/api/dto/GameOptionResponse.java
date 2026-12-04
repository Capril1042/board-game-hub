package com.boardgamehub.api.dto;

import java.util.UUID;

import com.boardgamehub.service.GameOptionSummary;

/** A game option: who added it and how many votes it has. */
public record GameOptionResponse(UUID id, String name, UUID addedById, String addedByDisplayName, long voteCount) {

    public static GameOptionResponse from(GameOptionSummary option) {
        return new GameOptionResponse(option.id(), option.name(), option.addedById(), option.addedByDisplayName(),
                option.voteCount());
    }
}
