package com.boardgamehub.db;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * Verifies the structure produced by {@code V1__init.sql}: tables, columns, constraints and
 * indexes, read from the PostgreSQL catalogs.
 */
class SchemaMigrationTest extends AbstractDatabaseTest {

    private static final List<String> APP_TABLES =
            List.of("game_night", "participant", "game_option", "vote");

    @Test
    @DisplayName("Flyway recorded V1 (init) as successful")
    void flywayAppliedV1() {
        Map<String, Object> row = jdbc.queryForMap(
                "SELECT description, type, success FROM flyway_schema_history WHERE version = '1'");

        assertThat(row)
                .containsEntry("description", "init")
                .containsEntry("type", "SQL")
                .containsEntry("success", true);
    }

    @Test
    @DisplayName("Exactly the four application tables exist in the public schema")
    void applicationTablesExist() {
        List<String> tables = jdbc.queryForList("""
                SELECT table_name FROM information_schema.tables
                WHERE table_schema = 'public'
                  AND table_type = 'BASE TABLE'
                  AND table_name <> 'flyway_schema_history'
                """, String.class);

        assertThat(tables).containsExactlyInAnyOrderElementsOf(APP_TABLES);
    }

    @Test
    @DisplayName("Columns have the approved types, lengths, nullability and defaults")
    void columnsMatchApprovedDefinitions() {
        List<String> columns = jdbc.queryForList("""
                SELECT table_name || ' | ' || column_name || ' | ' || data_type
                       || ' | ' || coalesce(character_maximum_length::text, '-')
                       || ' | ' || is_nullable
                       || ' | ' || coalesce(column_default, '-')
                FROM information_schema.columns
                WHERE table_schema = 'public'
                  AND table_name IN ('game_night', 'participant', 'game_option', 'vote')
                ORDER BY table_name, ordinal_position
                """, String.class);

        assertThat(columns).containsExactly(
                "game_night | id | uuid | - | NO | gen_random_uuid()",
                "game_night | title | character varying | 100 | NO | -",
                "game_night | share_code | character varying | 12 | NO | -",
                "game_night | created_at | timestamp with time zone | - | NO | now()",
                "game_option | id | uuid | - | NO | gen_random_uuid()",
                "game_option | game_night_id | uuid | - | NO | -",
                "game_option | name | character varying | 100 | NO | -",
                "game_option | added_by | uuid | - | NO | -",
                "game_option | created_at | timestamp with time zone | - | NO | now()",
                "participant | id | uuid | - | NO | gen_random_uuid()",
                "participant | game_night_id | uuid | - | NO | -",
                "participant | display_name | character varying | 40 | NO | -",
                "participant | token_hash | character | 64 | NO | -",
                "participant | created_at | timestamp with time zone | - | NO | now()",
                "vote | id | uuid | - | NO | gen_random_uuid()",
                "vote | game_night_id | uuid | - | NO | -",
                "vote | participant_id | uuid | - | NO | -",
                "vote | game_option_id | uuid | - | NO | -",
                "vote | created_at | timestamp with time zone | - | NO | now()",
                "vote | updated_at | timestamp with time zone | - | NO | now()");
    }

    @Test
    @DisplayName("game_night has no status column (out of MVP scope)")
    void gameNightHasNoStatusColumn() {
        Integer count = jdbc.queryForObject("""
                SELECT count(*) FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'game_night' AND column_name = 'status'
                """, Integer.class);

        assertThat(count).isZero();
    }

    @Test
    @DisplayName("Primary key, unique and foreign key constraints have the approved definitions")
    void keyConstraintsMatchApprovedDefinitions() {
        List<String> constraints = jdbc.queryForList("""
                SELECT c.relname || ' | ' || con.conname || ' | ' || pg_get_constraintdef(con.oid)
                FROM pg_constraint con
                JOIN pg_class c ON c.oid = con.conrelid
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'public'
                  AND c.relname IN ('game_night', 'participant', 'game_option', 'vote')
                  AND con.contype IN ('p', 'u', 'f')
                """, String.class);

        assertThat(constraints).containsExactlyInAnyOrder(
                "game_night | pk_game_night | PRIMARY KEY (id)",
                "game_night | uq_game_night_share_code | UNIQUE (share_code)",

                "participant | pk_participant | PRIMARY KEY (id)",
                "participant | fk_participant_game_night | FOREIGN KEY (game_night_id) REFERENCES game_night(id)",
                "participant | uq_participant_game_night_id_id | UNIQUE (game_night_id, id)",
                "participant | uq_participant_token_hash | UNIQUE (token_hash)",

                "game_option | pk_game_option | PRIMARY KEY (id)",
                "game_option | fk_game_option_game_night | FOREIGN KEY (game_night_id) REFERENCES game_night(id)",
                "game_option | fk_game_option_added_by | "
                        + "FOREIGN KEY (game_night_id, added_by) REFERENCES participant(game_night_id, id)",
                "game_option | uq_game_option_game_night_id_id | UNIQUE (game_night_id, id)",

                "vote | pk_vote | PRIMARY KEY (id)",
                "vote | uq_vote_participant | UNIQUE (participant_id)",
                "vote | fk_vote_participant | "
                        + "FOREIGN KEY (game_night_id, participant_id) REFERENCES participant(game_night_id, id)",
                "vote | fk_vote_game_option | "
                        + "FOREIGN KEY (game_night_id, game_option_id) REFERENCES game_option(game_night_id, id)");
    }

    @Test
    @DisplayName("Check constraints exist for blank and untrimmed names")
    void checkConstraintsExist() {
        List<String> checks = jdbc.queryForList("""
                SELECT c.relname || ' | ' || con.conname
                FROM pg_constraint con
                JOIN pg_class c ON c.oid = con.conrelid
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'public'
                  AND c.relname IN ('game_night', 'participant', 'game_option', 'vote')
                  AND con.contype = 'c'
                """, String.class);

        assertThat(checks).containsExactlyInAnyOrder(
                "game_night | ck_game_night_title_not_blank",
                "game_night | ck_game_night_title_trimmed",
                "participant | ck_participant_display_name_not_blank",
                "participant | ck_participant_display_name_trimmed",
                "game_option | ck_game_option_name_not_blank",
                "game_option | ck_game_option_name_trimmed");
    }

    @Test
    @DisplayName("No foreign key cascades: every delete and update rule is NO ACTION")
    void foreignKeysDoNotCascade() {
        List<String> rules = jdbc.queryForList("""
                SELECT con.conname || ' | ' || con.confdeltype::text || ' | ' || con.confupdtype::text
                FROM pg_constraint con
                JOIN pg_class c ON c.oid = con.conrelid
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'public'
                  AND c.relname IN ('game_night', 'participant', 'game_option', 'vote')
                  AND con.contype = 'f'
                """, String.class);

        // 'a' = NO ACTION in pg_constraint.confdeltype / confupdtype.
        assertThat(rules).containsExactlyInAnyOrder(
                "fk_participant_game_night | a | a",
                "fk_game_option_game_night | a | a",
                "fk_game_option_added_by | a | a",
                "fk_vote_participant | a | a",
                "fk_vote_game_option | a | a");
    }

    @Test
    @DisplayName("Case-insensitive unique indexes and foreign-key support indexes exist")
    void secondaryIndexesMatchApprovedDefinitions() {
        List<String> indexes = jdbc.queryForList("""
                SELECT indexdef FROM pg_indexes
                WHERE schemaname = 'public'
                  AND tablename IN ('game_night', 'participant', 'game_option', 'vote')
                  AND (indexname LIKE 'ux\\_%' OR indexname LIKE 'idx\\_%')
                """, String.class);

        assertThat(indexes).containsExactlyInAnyOrder(
                "CREATE UNIQUE INDEX ux_participant_game_night_display_name_ci ON public.participant "
                        + "USING btree (game_night_id, lower((display_name)::text))",
                "CREATE UNIQUE INDEX ux_game_option_game_night_name_ci ON public.game_option "
                        + "USING btree (game_night_id, lower((name)::text))",
                "CREATE INDEX idx_game_option_game_night_added_by ON public.game_option "
                        + "USING btree (game_night_id, added_by)",
                "CREATE INDEX idx_vote_game_night_game_option ON public.vote "
                        + "USING btree (game_night_id, game_option_id)");
    }
}
