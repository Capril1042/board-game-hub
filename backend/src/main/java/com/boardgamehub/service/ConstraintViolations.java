package com.boardgamehub.service;

import java.util.Optional;

import org.hibernate.exception.ConstraintViolationException;
import org.springframework.dao.DataIntegrityViolationException;

/**
 * Finds the name of the database constraint or unique index behind a
 * {@link DataIntegrityViolationException}, so services can translate known violations into domain
 * exceptions.
 *
 * <p>The name comes only from Hibernate's {@link ConstraintViolationException#getConstraintName()}.
 * For PostgreSQL, Hibernate reads it from the error message text ({@code ... constraint "name"}),
 * which assumes the server writes its messages in English ({@code lc_messages}). PostgreSQL uses
 * that wording for unique indexes too, so index names such as
 * {@code ux_participant_game_night_display_name_ci} are found. If the server uses another language,
 * no name is found: callers then rethrow the original exception unchanged, so a violation is never
 * mapped to the wrong reason.
 *
 * <p>For a NOT NULL violation Hibernate reports the column name in the same field. Callers only act
 * on constraint names they know, so this cannot be mistaken for a constraint.
 */
final class ConstraintViolations {

    private ConstraintViolations() {
    }

    /** Returns the violated constraint's name, or empty if Hibernate did not report one. */
    static Optional<String> constraintName(DataIntegrityViolationException exception) {
        for (Throwable cause = exception; cause != null; cause = next(cause)) {
            if (cause instanceof ConstraintViolationException violation) {
                return Optional.ofNullable(violation.getConstraintName());
            }
        }
        return Optional.empty();
    }

    private static Throwable next(Throwable cause) {
        Throwable next = cause.getCause();
        return next == cause ? null : next;
    }
}
