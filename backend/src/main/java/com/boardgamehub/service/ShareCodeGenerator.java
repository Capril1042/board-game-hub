package com.boardgamehub.service;

import java.security.SecureRandom;
import java.util.Locale;

import org.springframework.stereotype.Component;

/**
 * Generates game night share codes: 10 characters from an alphabet without look-alike characters
 * (no 0, 1, I, L or O). The 31-symbol alphabet gives about 49.5 bits of randomness per code.
 *
 * <p>A Spring bean rather than static methods so tests can replace it to force collisions.
 */
@Component
class ShareCodeGenerator {

    static final String ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
    static final int LENGTH = 10;

    private final SecureRandom random = new SecureRandom();

    /** Returns a new random share code. */
    String next() {
        StringBuilder code = new StringBuilder(LENGTH);
        for (int i = 0; i < LENGTH; i++) {
            code.append(ALPHABET.charAt(random.nextInt(ALPHABET.length())));
        }
        return code.toString();
    }

    /**
     * Normalizes a share code typed by a user: trims it (as {@link TextInput#trim} does) and
     * upper-cases it with {@link Locale#ROOT}. Returns {@code null} for {@code null}; callers treat
     * that as an unknown share code.
     */
    static String normalize(String shareCode) {
        return shareCode == null ? null : TextInput.trim(shareCode).toUpperCase(Locale.ROOT);
    }
}
