package com.boardgamehub.db;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;

import jakarta.persistence.EntityManager;
import jakarta.persistence.PersistenceContext;

import org.hibernate.resource.jdbc.spi.StatementInspector;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;

import com.boardgamehub.domain.GameNight;

/**
 * Proof of concept for decision D1: PostgreSQL ({@code DEFAULT gen_random_uuid()}) generates the
 * {@code game_night} primary key, and Hibernate retrieves it after the insert using
 * {@code GenerationType.IDENTITY}. Also verifies {@code created_at} comes from {@code DEFAULT now()}.
 *
 * <p>A test-only Hibernate {@link StatementInspector} records the SQL so the test can prove that
 * neither {@code id} nor {@code created_at} is sent by the application.
 */
@SpringBootTest(properties =
        "spring.jpa.properties.hibernate.session_factory.statement_inspector="
                + "com.boardgamehub.db.GameNightIdGenerationTest$RecordingStatementInspector")
class GameNightIdGenerationTest extends AbstractDatabaseTest {

    @PersistenceContext
    EntityManager entityManager;

    @BeforeEach
    void clearRecordedSql() {
        RecordingStatementInspector.STATEMENTS.clear();
    }

    @Test
    @DisplayName("PostgreSQL generates the UUID id and created_at; Hibernate reads both back on persist")
    void databaseGeneratesIdAndCreatedAt() {
        GameNight gameNight = new GameNight("Friday games", randomShareCode());
        assertThat(gameNight.getId()).isNull();
        assertThat(gameNight.getCreatedAt()).isNull();

        entityManager.persist(gameNight);
        entityManager.flush();

        assertThat(gameNight.getId()).isNotNull();
        assertThat(gameNight.getCreatedAt()).isNotNull();

        StoredRow stored = jdbc.queryForObject(
                "SELECT id, created_at FROM game_night WHERE share_code = ?",
                (rs, rowNum) -> new StoredRow(
                        rs.getObject("id", UUID.class),
                        rs.getObject("created_at", OffsetDateTime.class).toInstant()),
                gameNight.getShareCode());
        assertThat(stored.id()).isEqualTo(gameNight.getId());
        assertThat(stored.createdAt()).isEqualTo(gameNight.getCreatedAt());
    }

    @Test
    @DisplayName("the INSERT sends neither id nor created_at, so the database defaults are used")
    void insertOmitsDatabaseGeneratedColumns() {
        entityManager.persist(new GameNight("Saturday games", randomShareCode()));
        entityManager.flush();

        List<String> inserts = RecordingStatementInspector.STATEMENTS.stream()
                .map(sql -> sql.toLowerCase(Locale.ROOT))
                .filter(sql -> sql.startsWith("insert into game_night"))
                .toList();
        assertThat(inserts).hasSize(1);

        String insert = inserts.getFirst();
        String columnList = insert.substring(insert.indexOf('(') + 1, insert.indexOf(')'));
        List<String> columns = Arrays.stream(columnList.split(",")).map(String::trim).toList();
        assertThat(columns).containsExactlyInAnyOrder("share_code", "title");
    }

    @Test
    @DisplayName("a reloaded entity has the database-generated id and created_at")
    void reloadedEntityMatches() {
        GameNight gameNight = new GameNight("Sunday games", randomShareCode());
        entityManager.persist(gameNight);
        entityManager.flush();
        UUID id = gameNight.getId();
        entityManager.clear();

        GameNight reloaded = entityManager.find(GameNight.class, id);

        assertThat(reloaded).isNotNull();
        assertThat(reloaded).isNotSameAs(gameNight);
        assertThat(reloaded.getId()).isEqualTo(id);
        assertThat(reloaded.getTitle()).isEqualTo("Sunday games");
        assertThat(reloaded.getShareCode()).isEqualTo(gameNight.getShareCode());
        assertThat(reloaded.getCreatedAt()).isEqualTo(gameNight.getCreatedAt());
    }

    private record StoredRow(UUID id, Instant createdAt) {
    }

    /** Records every SQL statement Hibernate prepares in this test's application context. */
    public static class RecordingStatementInspector implements StatementInspector {

        static final List<String> STATEMENTS = new CopyOnWriteArrayList<>();

        @Override
        public String inspect(String sql) {
            STATEMENTS.add(sql);
            return sql;
        }
    }
}
