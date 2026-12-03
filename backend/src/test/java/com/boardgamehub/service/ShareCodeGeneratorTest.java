package com.boardgamehub.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.HashSet;
import java.util.Set;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class ShareCodeGeneratorTest {

    private final ShareCodeGenerator generator = new ShareCodeGenerator();

    @Test
    @DisplayName("every code is 10 characters from the unambiguous alphabet, and the whole alphabet is used")
    void codeFormat() {
        assertThat(ShareCodeGenerator.ALPHABET).hasSize(31).doesNotContain("0", "1", "I", "L", "O");

        Set<Character> seen = new HashSet<>();
        for (int i = 0; i < 1_000; i++) {
            String code = generator.next();
            assertThat(code).matches("[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{10}");
            code.chars().forEach(c -> seen.add((char) c));
        }
        assertThat(seen).hasSize(31);
    }

    @Test
    @DisplayName("normalize trims and upper-cases")
    void normalize() {
        assertThat(ShareCodeGenerator.normalize(" abcd2345xy ")).isEqualTo("ABCD2345XY");
        assertThat(ShareCodeGenerator.normalize(" AbCd2345Xy\t")).isEqualTo("ABCD2345XY");
    }

    @Test
    @DisplayName("normalize returns null for null")
    void normalizeNull() {
        assertThat(ShareCodeGenerator.normalize(null)).isNull();
    }
}
