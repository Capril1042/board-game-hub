package com.boardgamehub.db;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;

import java.sql.SQLException;
import java.util.UUID;

import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

/**
 * Base class for database integration tests.
 *
 * <p>Runs against the real PostgreSQL test database ({@code boardgamehub_test}) after Flyway has
 * applied all migrations. Every test runs in a transaction that is rolled back afterwards, so tests
 * leave no data behind and do not depend on each other.
 *
 * <p>PostgreSQL aborts a transaction after any error, so a test that expects a constraint violation
 * must make the failing statement its last database call.
 */
@SpringBootTest
@ActiveProfiles("test")
@Transactional
abstract class AbstractDatabaseTest {

    static final String UNIQUE_VIOLATION = "23505";
    static final String FOREIGN_KEY_VIOLATION = "23503";
    static final String CHECK_VIOLATION = "23514";
    static final String NOT_NULL_VIOLATION = "23502";
    static final String STRING_TOO_LONG = "22001";

    @Autowired
    JdbcTemplate jdbc;

    // ---------------------------------------------------------------- test data

    static String randomShareCode() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 12).toUpperCase();
    }

    /** 64 lowercase hex characters, the shape of a SHA-256 hex digest. */
    static String randomTokenHash() {
        return (UUID.randomUUID().toString() + UUID.randomUUID()).replace("-", "");
    }

    static String randomSuffix() {
        return UUID.randomUUID().toString().substring(0, 8);
    }

    UUID insertGameNight() {
        return insertGameNight("Game night " + randomSuffix(), randomShareCode());
    }

    UUID insertGameNight(String title, String shareCode) {
        return jdbc.queryForObject(
                "INSERT INTO game_night (title, share_code) VALUES (?, ?) RETURNING id",
                UUID.class, title, shareCode);
    }

    UUID insertParticipant(UUID gameNightId) {
        return insertParticipant(gameNightId, "Player " + randomSuffix(), randomTokenHash());
    }

    UUID insertParticipant(UUID gameNightId, String displayName) {
        return insertParticipant(gameNightId, displayName, randomTokenHash());
    }

    UUID insertParticipant(UUID gameNightId, String displayName, String tokenHash) {
        return jdbc.queryForObject(
                "INSERT INTO participant (game_night_id, display_name, token_hash) VALUES (?, ?, ?) RETURNING id",
                UUID.class, gameNightId, displayName, tokenHash);
    }

    UUID insertGameOption(UUID gameNightId, UUID addedBy) {
        return insertGameOption(gameNightId, "Game " + randomSuffix(), addedBy);
    }

    UUID insertGameOption(UUID gameNightId, String name, UUID addedBy) {
        return jdbc.queryForObject(
                "INSERT INTO game_option (game_night_id, name, added_by) VALUES (?, ?, ?) RETURNING id",
                UUID.class, gameNightId, name, addedBy);
    }

    UUID insertVote(UUID gameNightId, UUID participantId, UUID gameOptionId) {
        return jdbc.queryForObject(
                "INSERT INTO vote (game_night_id, participant_id, game_option_id) VALUES (?, ?, ?) RETURNING id",
                UUID.class, gameNightId, participantId, gameOptionId);
    }

    // ---------------------------------------------------------------- assertions

    /**
     * Asserts that {@code call} fails with the given PostgreSQL SQLSTATE and, if {@code quotedName}
     * is not null, that the error message names that constraint, index or column.
     *
     * @return the underlying {@link SQLException} for further assertions
     */
    static SQLException assertSqlError(ThrowingCallable call, String sqlState, String quotedName) {
        Throwable thrown = catchThrowable(call);
        assertThat(thrown).as("expected a database error with SQLSTATE %s", sqlState).isNotNull();

        SQLException sqlException = findSqlException(thrown);
        // Cast: SQLException is Iterable, which makes assertThat(...) ambiguous.
        assertThat((Object) sqlException)
                .as("no SQLException in cause chain of %s", thrown)
                .isNotNull();
        assertThat(sqlException.getSQLState())
                .as("SQLSTATE for: %s", sqlException.getMessage())
                .isEqualTo(sqlState);
        if (quotedName != null) {
            assertThat(sqlException.getMessage()).contains("\"" + quotedName + "\"");
        }
        return sqlException;
    }

    private static SQLException findSqlException(Throwable thrown) {
        for (Throwable t = thrown; t != null; t = t.getCause()) {
            if (t instanceof SQLException sqlException) {
                return sqlException;
            }
            if (t.getCause() == t) {
                break;
            }
        }
        return null;
    }
}
