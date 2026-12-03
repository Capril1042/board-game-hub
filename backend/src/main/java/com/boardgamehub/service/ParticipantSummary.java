package com.boardgamehub.service;

import java.time.Instant;
import java.util.UUID;

import com.boardgamehub.domain.Participant;

/** A participant as other parts of the application see them. Never includes the token or its hash. */
public record ParticipantSummary(UUID id, String displayName, Instant joinedAt) {

    static ParticipantSummary from(Participant participant) {
        return new ParticipantSummary(participant.getId(), participant.getDisplayName(), participant.getCreatedAt());
    }
}
