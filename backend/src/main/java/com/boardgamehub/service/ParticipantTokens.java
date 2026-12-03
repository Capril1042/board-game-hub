package com.boardgamehub.service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Objects;

/**
 * Creates participant tokens and the hashes stored for them.
 *
 * <p>A token is 32 bytes from {@link SecureRandom}, encoded as URL-safe Base64 without padding (43
 * characters). It is returned to the participant once and never stored: the database keeps only
 * its SHA-256 hash, as 64 lowercase hexadecimal characters in {@code participant.token_hash}. A
 * token this random needs no salt.
 */
final class ParticipantTokens {

    private static final int TOKEN_BYTES = 32;
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Base64.Encoder ENCODER = Base64.getUrlEncoder().withoutPadding();
    private static final HexFormat HEX = HexFormat.of(); // lowercase by default

    private ParticipantTokens() {
    }

    /** Returns a new random token. */
    static String newToken() {
        byte[] bytes = new byte[TOKEN_BYTES];
        RANDOM.nextBytes(bytes);
        return ENCODER.encodeToString(bytes);
    }

    /** Returns the SHA-256 hash of the token's UTF-8 bytes, as 64 lowercase hexadecimal characters. */
    static String hash(String token) {
        Objects.requireNonNull(token, "token");
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HEX.formatHex(digest.digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            // Every Java platform is required to support SHA-256.
            throw new IllegalStateException("SHA-256 is not available", e);
        }
    }
}
