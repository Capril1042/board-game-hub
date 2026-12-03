package com.boardgamehub.service;

/**
 * Trims and validates free-text input before it reaches the database.
 *
 * <p>Trimming removes every leading and trailing code point for which
 * {@link Character#isWhitespace(int)} or {@link Character#isSpaceChar(int)} is true. That includes
 * the plain space (U+0020) removed by PostgreSQL's {@code btrim}, so a trimmed value always passes
 * the schema's {@code value = btrim(value)} checks. It also removes the no-break spaces (U+00A0,
 * U+2007, U+202F), so a value made only of them is rejected as blank. Spaces inside the value are
 * kept.
 *
 * <p>Lengths are counted in Unicode code points, as PostgreSQL counts {@code VARCHAR(n)}
 * characters in a UTF-8 database; {@link String#length()} would count some characters twice.
 */
final class TextInput {

    private TextInput() {
    }

    /**
     * Returns {@code value} trimmed.
     *
     * @throws InvalidInputException if the value is null, blank after trimming, or longer than
     *         {@code maxCodePoints} code points after trimming
     */
    static String require(String value, String field, int maxCodePoints) {
        if (value == null) {
            throw new InvalidInputException(field, field + " is required");
        }
        String trimmed = trim(value);
        if (trimmed.isEmpty()) {
            throw new InvalidInputException(field, field + " must not be blank");
        }
        if (trimmed.codePointCount(0, trimmed.length()) > maxCodePoints) {
            throw new InvalidInputException(field, field + " must be at most " + maxCodePoints + " characters");
        }
        return trimmed;
    }

    static String trim(String value) {
        int start = 0;
        int end = value.length();
        while (start < end) {
            int codePoint = value.codePointAt(start);
            if (!isSpace(codePoint)) {
                break;
            }
            start += Character.charCount(codePoint);
        }
        while (end > start) {
            int codePoint = value.codePointBefore(end);
            if (!isSpace(codePoint)) {
                break;
            }
            end -= Character.charCount(codePoint);
        }
        return value.substring(start, end);
    }

    private static boolean isSpace(int codePoint) {
        return Character.isWhitespace(codePoint) || Character.isSpaceChar(codePoint);
    }
}
