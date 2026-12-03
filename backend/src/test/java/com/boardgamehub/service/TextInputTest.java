package com.boardgamehub.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class TextInputTest {

    private static final String EMOJI = "🎲"; // U+1F3B2 game die: 1 code point, 2 UTF-16 chars

    @Test
    @DisplayName("removes spaces, tabs, newlines and no-break spaces from both ends")
    void trimsBothEnds() {
        assertThat(TextInput.require(" \t\n    Catan    \n\t ", "name", 100))
                .isEqualTo("Catan");
    }

    @Test
    @DisplayName("keeps spaces inside the value")
    void keepsInnerSpaces() {
        assertThat(TextInput.require("  Ticket  to Ride  ", "name", 100)).isEqualTo("Ticket  to Ride");
    }

    @Test
    @DisplayName("rejects null")
    void rejectsNull() {
        assertThatThrownBy(() -> TextInput.require(null, "title", 100))
                .isInstanceOf(InvalidInputException.class)
                .hasMessage("title is required");
    }

    @Test
    @DisplayName("rejects empty and whitespace-only values, including only no-break spaces")
    void rejectsBlank() {
        for (String blank : new String[] {"", " ", "\t\n", "   "}) {
            assertThatThrownBy(() -> TextInput.require(blank, "title", 100))
                    .isInstanceOf(InvalidInputException.class)
                    .hasMessage("title must not be blank");
        }
    }

    @Test
    @DisplayName("accepts exactly the limit in code points, even when each is two UTF-16 chars")
    void acceptsLimitInCodePoints() {
        String value = EMOJI.repeat(40);
        assertThat(value.length()).isEqualTo(80);

        assertThat(TextInput.require(value, "displayName", 40)).isEqualTo(value);
    }

    @Test
    @DisplayName("rejects one code point over the limit; surrounding spaces do not count")
    void rejectsOverLimit() {
        assertThat(TextInput.require("  " + "a".repeat(40) + "  ", "displayName", 40)).hasSize(40);

        assertThatThrownBy(() -> TextInput.require(EMOJI.repeat(41), "displayName", 40))
                .isInstanceOf(InvalidInputException.class)
                .hasMessage("displayName must be at most 40 characters");
    }

    @Test
    @DisplayName("the exception names the invalid field")
    void exceptionNamesField() {
        assertThatThrownBy(() -> TextInput.require(" ", "displayName", 40))
                .isInstanceOfSatisfying(InvalidInputException.class,
                        e -> assertThat(e.field()).isEqualTo("displayName"));
    }
}
