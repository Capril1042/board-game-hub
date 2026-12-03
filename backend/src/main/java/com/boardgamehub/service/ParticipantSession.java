package com.boardgamehub.service;

import java.util.UUID;

/**
 * The result of joining a game night: who the participant is, and the raw participant token they
 * must present on later requests.
 *
 * <p>This is the only place the raw token appears. The database stores only its SHA-256 hash, so
 * the token cannot be recovered later. {@link #toString()} hides it so it cannot leak into logs.
 */
public record ParticipantSession(String shareCode, UUID participantId, String displayName, String token) {

    @Override
    public String toString() {
        return "ParticipantSession[shareCode=" + shareCode + ", participantId=" + participantId
                + ", displayName=" + displayName + ", token=<redacted>]";
    }
}
