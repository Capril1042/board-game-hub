package com.boardgamehub.db;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;

/**
 * Verifies the behaviour enforced by {@code V1__init.sql}: defaults, uniqueness, length limits,
 * composite foreign keys that keep data inside one game night, and the absence of cascades.
 */
class SchemaConstraintsTest extends AbstractDatabaseTest {

    @Nested
    @DisplayName("Defaults")
    class Defaults {

        @Test
        @DisplayName("ids and timestamps are generated; a new vote has created_at = updated_at")
        void idsAndTimestampsAreGenerated() {
            UUID night = insertGameNight();
            UUID participant = insertParticipant(night);
            UUID option = insertGameOption(night, participant);
            UUID vote = insertVote(night, participant, option);

            assertThat(night).isNotNull();
            assertThat(participant).isNotNull();
            assertThat(option).isNotNull();
            assertThat(vote).isNotNull();

            assertThat(createdAt("game_night", night)).isNotNull();
            assertThat(createdAt("participant", participant)).isNotNull();
            assertThat(createdAt("game_option", option)).isNotNull();

            Map<String, Object> voteRow =
                    jdbc.queryForMap("SELECT created_at, updated_at FROM vote WHERE id = ?", vote);
            assertThat(voteRow.get("created_at")).isNotNull().isEqualTo(voteRow.get("updated_at"));
        }

        @Test
        @DisplayName("changing a vote can advance updated_at while created_at stays unchanged")
        void updatedAtIsIndependentOfCreatedAt() {
            UUID night = insertGameNight();
            UUID participant = insertParticipant(night);
            UUID firstOption = insertGameOption(night, participant);
            UUID secondOption = insertGameOption(night, participant);
            UUID vote = insertVote(night, participant, firstOption);
            OffsetDateTime createdBefore = timestamp("created_at", vote);

            jdbc.update(
                    "UPDATE vote SET game_option_id = ?, updated_at = clock_timestamp() WHERE id = ?",
                    secondOption, vote);

            assertThat(timestamp("created_at", vote)).isEqualTo(createdBefore);
            assertThat(timestamp("updated_at", vote)).isAfter(createdBefore);
        }

        private OffsetDateTime createdAt(String table, UUID id) {
            return jdbc.queryForObject(
                    "SELECT created_at FROM " + table + " WHERE id = ?",
                    (rs, rowNum) -> rs.getObject(1, OffsetDateTime.class), id);
        }

        private OffsetDateTime timestamp(String column, UUID voteId) {
            return jdbc.queryForObject(
                    "SELECT " + column + " FROM vote WHERE id = ?",
                    (rs, rowNum) -> rs.getObject(1, OffsetDateTime.class), voteId);
        }
    }

    @Nested
    @DisplayName("Share codes")
    class ShareCodes {

        @Test
        @DisplayName("are unique across game nights")
        void shareCodesAreUnique() {
            String shareCode = randomShareCode();
            insertGameNight("First night", shareCode);

            assertSqlError(() -> insertGameNight("Second night", shareCode),
                    UNIQUE_VIOLATION, "uq_game_night_share_code");
        }

        @Test
        @DisplayName("are limited to 12 characters")
        void shareCodeMaxLength() {
            insertGameNight("Twelve", "ABCDEFGHJKMN");

            assertSqlError(() -> insertGameNight("Thirteen", "ABCDEFGHJKMNP"), STRING_TOO_LONG, null);
        }

        @Test
        @DisplayName("are required")
        void shareCodeRequired() {
            assertSqlError(() -> insertGameNight("No code", null), NOT_NULL_VIOLATION, "share_code");
        }
    }

    @Nested
    @DisplayName("Participant token hashes")
    class TokenHashes {

        @Test
        @DisplayName("are globally unique")
        void tokenHashIsGloballyUnique() {
            UUID night = insertGameNight();
            String tokenHash = randomTokenHash();
            insertParticipant(night, "Alice", tokenHash);

            assertSqlError(() -> insertParticipant(night, "Bob", tokenHash),
                    UNIQUE_VIOLATION, "uq_participant_token_hash");
        }

        @Test
        @DisplayName("are unique across game nights")
        void tokenHashUniqueAcrossNights() {
            UUID firstNight = insertGameNight();
            UUID secondNight = insertGameNight();
            String tokenHash = randomTokenHash();
            insertParticipant(firstNight, "Alice", tokenHash);

            assertSqlError(() -> insertParticipant(secondNight, "Alice", tokenHash),
                    UNIQUE_VIOLATION, "uq_participant_token_hash");
        }

        @Test
        @DisplayName("are limited to 64 characters")
        void tokenHashMaxLength() {
            UUID night = insertGameNight();

            assertSqlError(() -> insertParticipant(night, "Alice", randomTokenHash() + "a"),
                    STRING_TOO_LONG, null);
        }
    }

    @Nested
    @DisplayName("Participant display names")
    class DisplayNames {

        @Test
        @DisplayName("are case-insensitively unique within a game night")
        void caseInsensitiveUniqueWithinNight() {
            UUID night = insertGameNight();
            insertParticipant(night, "Alice");

            assertSqlError(() -> insertParticipant(night, "alice"),
                    UNIQUE_VIOLATION, "ux_participant_game_night_display_name_ci");
        }

        @Test
        @DisplayName("may repeat across game nights")
        void sameNameAllowedInDifferentNights() {
            UUID participantA = insertParticipant(insertGameNight(), "Alice");
            UUID participantB = insertParticipant(insertGameNight(), "Alice");

            assertThat(participantA).isNotEqualTo(participantB);
        }

        @Test
        @DisplayName("compare non-ASCII letters case-insensitively (en_US.UTF-8 database locale)")
        void nonAsciiCaseInsensitive() {
            UUID night = insertGameNight();
            insertParticipant(night, "Émile");

            assertSqlError(() -> insertParticipant(night, "émile"),
                    UNIQUE_VIOLATION, "ux_participant_game_night_display_name_ci");
        }

        @Test
        @DisplayName("are limited to 40 characters")
        void displayNameMaxLength() {
            UUID night = insertGameNight();
            insertParticipant(night, "a".repeat(40));

            assertSqlError(() -> insertParticipant(night, "b".repeat(41)), STRING_TOO_LONG, null);
        }

        @Test
        @DisplayName("must not be blank")
        void displayNameNotBlank() {
            UUID night = insertGameNight();

            assertSqlError(() -> insertParticipant(night, "   "),
                    CHECK_VIOLATION, "ck_participant_display_name_not_blank");
        }

        @Test
        @DisplayName("must be trimmed")
        void displayNameTrimmed() {
            UUID night = insertGameNight();

            assertSqlError(() -> insertParticipant(night, " Bob"),
                    CHECK_VIOLATION, "ck_participant_display_name_trimmed");
        }
    }

    @Nested
    @DisplayName("Game night titles")
    class Titles {

        @Test
        @DisplayName("are limited to 100 characters")
        void titleMaxLength() {
            insertGameNight("t".repeat(100), randomShareCode());

            assertSqlError(() -> insertGameNight("t".repeat(101), randomShareCode()), STRING_TOO_LONG, null);
        }

        @Test
        @DisplayName("must not be blank")
        void titleNotBlank() {
            assertSqlError(() -> insertGameNight("  ", randomShareCode()),
                    CHECK_VIOLATION, "ck_game_night_title_not_blank");
        }

        @Test
        @DisplayName("must be trimmed")
        void titleTrimmed() {
            assertSqlError(() -> insertGameNight("Friday ", randomShareCode()),
                    CHECK_VIOLATION, "ck_game_night_title_trimmed");
        }
    }

    @Nested
    @DisplayName("Game options")
    class GameOptions {

        @Test
        @DisplayName("names are case-insensitively unique within a game night")
        void caseInsensitiveUniqueWithinNight() {
            UUID night = insertGameNight();
            UUID participant = insertParticipant(night);
            insertGameOption(night, "Catan", participant);

            assertSqlError(() -> insertGameOption(night, "CATAN", participant),
                    UNIQUE_VIOLATION, "ux_game_option_game_night_name_ci");
        }

        @Test
        @DisplayName("names may repeat across game nights")
        void sameNameAllowedInDifferentNights() {
            UUID nightA = insertGameNight();
            UUID nightB = insertGameNight();
            UUID optionA = insertGameOption(nightA, "Catan", insertParticipant(nightA));
            UUID optionB = insertGameOption(nightB, "Catan", insertParticipant(nightB));

            assertThat(optionA).isNotEqualTo(optionB);
        }

        @Test
        @DisplayName("names are limited to 100 characters")
        void nameMaxLength() {
            UUID night = insertGameNight();
            UUID participant = insertParticipant(night);
            insertGameOption(night, "g".repeat(100), participant);

            assertSqlError(() -> insertGameOption(night, "h".repeat(101), participant), STRING_TOO_LONG, null);
        }

        @Test
        @DisplayName("names must not be blank")
        void nameNotBlank() {
            UUID night = insertGameNight();
            UUID participant = insertParticipant(night);

            assertSqlError(() -> insertGameOption(night, " ", participant),
                    CHECK_VIOLATION, "ck_game_option_name_not_blank");
        }

        @Test
        @DisplayName("names must be trimmed")
        void nameTrimmed() {
            UUID night = insertGameNight();
            UUID participant = insertParticipant(night);

            assertSqlError(() -> insertGameOption(night, "Catan ", participant),
                    CHECK_VIOLATION, "ck_game_option_name_trimmed");
        }

        @Test
        @DisplayName("can be added by a participant of the same game night")
        void addedByParticipantOfSameNight() {
            UUID night = insertGameNight();
            UUID participant = insertParticipant(night);

            UUID option = insertGameOption(night, participant);

            assertThat(jdbc.queryForObject("SELECT added_by FROM game_option WHERE id = ?", UUID.class, option))
                    .isEqualTo(participant);
        }

        @Test
        @DisplayName("cannot be added by a participant of another game night")
        void addedByParticipantOfOtherNightRejected() {
            UUID night = insertGameNight();
            UUID otherNight = insertGameNight();
            UUID outsider = insertParticipant(otherNight);

            assertSqlError(() -> insertGameOption(night, outsider),
                    FOREIGN_KEY_VIOLATION, "fk_game_option_added_by");
        }

        @Test
        @DisplayName("cannot be added by a non-existent participant")
        void addedByUnknownParticipantRejected() {
            UUID night = insertGameNight();

            assertSqlError(() -> insertGameOption(night, UUID.randomUUID()),
                    FOREIGN_KEY_VIOLATION, "fk_game_option_added_by");
        }
    }

    @Nested
    @DisplayName("Votes")
    class Votes {

        @Test
        @DisplayName("a participant can vote for a game option of their own game night")
        void validVote() {
            UUID night = insertGameNight();
            UUID participant = insertParticipant(night);
            UUID option = insertGameOption(night, participant);

            UUID vote = insertVote(night, participant, option);

            assertThat(vote).isNotNull();
        }

        @Test
        @DisplayName("a participant can vote only once")
        void oneVotePerParticipant() {
            UUID night = insertGameNight();
            UUID participant = insertParticipant(night);
            UUID firstOption = insertGameOption(night, participant);
            UUID secondOption = insertGameOption(night, participant);
            insertVote(night, participant, firstOption);

            assertSqlError(() -> insertVote(night, participant, secondOption),
                    UNIQUE_VIOLATION, "uq_vote_participant");
        }

        @Test
        @DisplayName("cannot target a game option from another game night")
        void optionFromOtherNightRejected() {
            UUID night = insertGameNight();
            UUID otherNight = insertGameNight();
            UUID voter = insertParticipant(night);
            UUID foreignOption = insertGameOption(otherNight, insertParticipant(otherNight));

            assertSqlError(() -> insertVote(night, voter, foreignOption),
                    FOREIGN_KEY_VIOLATION, "fk_vote_game_option");
        }

        @Test
        @DisplayName("cannot be cast by a participant from another game night")
        void participantFromOtherNightRejected() {
            UUID night = insertGameNight();
            UUID otherNight = insertGameNight();
            UUID option = insertGameOption(night, insertParticipant(night));
            UUID outsider = insertParticipant(otherNight);

            assertSqlError(() -> insertVote(night, outsider, option),
                    FOREIGN_KEY_VIOLATION, "fk_vote_participant");
        }

        @Test
        @DisplayName("cannot claim a game night that matches neither the participant nor the option")
        void mismatchedGameNightRejected() {
            UUID night = insertGameNight();
            UUID unrelatedNight = insertGameNight();
            UUID participant = insertParticipant(night);
            UUID option = insertGameOption(night, participant);

            SQLException error = assertSqlError(() -> insertVote(unrelatedNight, participant, option),
                    FOREIGN_KEY_VIOLATION, null);
            assertThat(error.getMessage()).containsAnyOf("\"fk_vote_participant\"", "\"fk_vote_game_option\"");
        }

        @Test
        @DisplayName("cannot be changed to a game option from another game night")
        void updateToOptionFromOtherNightRejected() {
            UUID night = insertGameNight();
            UUID otherNight = insertGameNight();
            UUID voter = insertParticipant(night);
            UUID ownOption = insertGameOption(night, voter);
            UUID foreignOption = insertGameOption(otherNight, insertParticipant(otherNight));
            UUID vote = insertVote(night, voter, ownOption);

            assertSqlError(() -> jdbc.update("UPDATE vote SET game_option_id = ? WHERE id = ?", foreignOption, vote),
                    FOREIGN_KEY_VIOLATION, "fk_vote_game_option");
        }
    }

    @Nested
    @DisplayName("No cascading deletes")
    class NoCascades {

        @Test
        @DisplayName("a game night with participants cannot be deleted")
        void deleteGameNightWithParticipantsRejected() {
            UUID night = insertGameNight();
            insertParticipant(night);

            assertSqlError(() -> jdbc.update("DELETE FROM game_night WHERE id = ?", night),
                    FOREIGN_KEY_VIOLATION, "fk_participant_game_night");
        }

        @Test
        @DisplayName("a participant who voted cannot be deleted")
        void deleteParticipantWithVoteRejected() {
            UUID night = insertGameNight();
            UUID voter = insertParticipant(night);
            UUID option = insertGameOption(night, insertParticipant(night));
            insertVote(night, voter, option);

            assertSqlError(() -> jdbc.update("DELETE FROM participant WHERE id = ?", voter),
                    FOREIGN_KEY_VIOLATION, "fk_vote_participant");
        }

        @Test
        @DisplayName("a participant who added a game option cannot be deleted")
        void deleteParticipantWhoAddedOptionRejected() {
            UUID night = insertGameNight();
            UUID adder = insertParticipant(night);
            insertGameOption(night, adder);

            assertSqlError(() -> jdbc.update("DELETE FROM participant WHERE id = ?", adder),
                    FOREIGN_KEY_VIOLATION, "fk_game_option_added_by");
        }

        @Test
        @DisplayName("a game option with votes cannot be deleted")
        void deleteGameOptionWithVotesRejected() {
            UUID night = insertGameNight();
            UUID participant = insertParticipant(night);
            UUID option = insertGameOption(night, participant);
            insertVote(night, participant, option);

            assertSqlError(() -> jdbc.update("DELETE FROM game_option WHERE id = ?", option),
                    FOREIGN_KEY_VIOLATION, "fk_vote_game_option");
        }
    }
}
