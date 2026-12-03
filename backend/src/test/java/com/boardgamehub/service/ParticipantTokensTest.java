package com.boardgamehub.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Base64;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class ParticipantTokensTest {

    @Test
    @DisplayName("a token is 32 random bytes as 43 URL-safe Base64 characters without padding")
    void tokenFormat() {
        String token = ParticipantTokens.newToken();

        assertThat(token).hasSize(43).matches("[A-Za-z0-9_-]{43}");
        assertThat(Base64.getUrlDecoder().decode(token)).hasSize(32);
    }

    @Test
    @DisplayName("two tokens differ")
    void tokensDiffer() {
        assertThat(ParticipantTokens.newToken()).isNotEqualTo(ParticipantTokens.newToken());
    }

    @Test
    @DisplayName("hash(\"abc\") matches the standard SHA-256 test vector")
    void hashKnownVector() {
        assertThat(ParticipantTokens.hash("abc"))
                .isEqualTo("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    }

    @Test
    @DisplayName("the hash of a token is 64 lowercase hexadecimal characters and differs from the token")
    void hashFormat() {
        String token = ParticipantTokens.newToken();
        String hash = ParticipantTokens.hash(token);

        assertThat(hash).matches("[0-9a-f]{64}").isNotEqualTo(token);
        assertThat(ParticipantTokens.hash(token)).isEqualTo(hash);
    }
}
