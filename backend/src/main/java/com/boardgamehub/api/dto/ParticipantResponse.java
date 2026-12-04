package com.boardgamehub.api.dto;

import java.time.Instant;
import java.util.UUID;

import com.boardgamehub.service.ParticipantSummary;

/** A participant of a game night, as shown in its public overview. */
public record ParticipantResponse(UUID id, String displayName, Instant joinedAt) {

    public static ParticipantResponse from(ParticipantSummary participant) {
        return new ParticipantResponse(participant.id(), participant.displayName(), participant.joinedAt());
    }
}
