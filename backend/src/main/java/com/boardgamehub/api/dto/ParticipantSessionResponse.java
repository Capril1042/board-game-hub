package com.boardgamehub.api.dto;

import java.util.UUID;

import com.boardgamehub.service.ParticipantSession;

/**
 * Returned when a game night is created or joined: who the participant is, and the raw participant
 * token they must send as {@code X-Participant-Token} on later requests. The token is returned only
 * here and cannot be recovered later.
 *
 * <p>{@link #toString()} hides the token so it cannot leak into logs.
 */
public record ParticipantSessionResponse(String shareCode, UUID participantId, String displayName, String token) {

    public static ParticipantSessionResponse from(ParticipantSession session) {
        return new ParticipantSessionResponse(session.shareCode(), session.participantId(), session.displayName(),
                session.token());
    }

    @Override
    public String toString() {
        return "ParticipantSessionResponse[shareCode=" + shareCode + ", participantId=" + participantId
                + ", displayName=" + displayName + ", token=<redacted>]";
    }
}
