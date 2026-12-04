package com.boardgamehub.api;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.UUID;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import org.springframework.transaction.annotation.Transactional;

import com.jayway.jsonpath.JsonPath;

/**
 * {@link GameNightController} end to end: HTTP request, controller, service layer, PostgreSQL, and
 * {@link ApiExceptionHandler}. Every test runs in a transaction that is rolled back afterwards.
 *
 * <p>PostgreSQL aborts a transaction after any error, so a test whose request fails on a database
 * constraint (a 409 for a duplicate name) makes that request its last database call.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class GameNightControllerTest {

    private static final String TOKEN_HEADER = GameNightController.PARTICIPANT_TOKEN_HEADER;
    private static final String ISO_INSTANT = "\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z";

    /** The alphabet of generated share codes (no 0, 1, I, L or O), and their format: 10 of its characters. */
    private static final String SHARE_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
    private static final String SHARE_CODE_FORMAT = "[" + SHARE_CODE_ALPHABET + "]{10}";
    /** How many candidates {@link #unusedShareCode()} tries before failing. */
    private static final int UNUSED_SHARE_CODE_CANDIDATES = 1_000;

    @Autowired
    MockMvcTester mvc;

    @Autowired
    JdbcTemplate jdbc;

    /** The parts of a create or join response that later requests need. */
    private record Session(String shareCode, String participantId, String token) {
    }

    // ---------------------------------------------------------------- request helpers

    private MvcTestResult postJson(String body, String uri, Object... uriVariables) {
        return mvc.post().uri(uri, uriVariables).contentType(MediaType.APPLICATION_JSON).content(body).exchange();
    }

    private MvcTestResult createRequest(String body) {
        return postJson(body, "/api/game-nights");
    }

    private MvcTestResult joinRequest(String shareCode, String body) {
        return postJson(body, "/api/game-nights/{shareCode}/participants", shareCode);
    }

    private MvcTestResult addGameRequest(String shareCode, String token, String body) {
        var request = mvc.post().uri("/api/game-nights/{shareCode}/games", shareCode)
                .contentType(MediaType.APPLICATION_JSON).content(body);
        return (token == null ? request : request.header(TOKEN_HEADER, token)).exchange();
    }

    private MvcTestResult voteRequest(String shareCode, String token, String body) {
        var request = mvc.put().uri("/api/game-nights/{shareCode}/votes", shareCode)
                .contentType(MediaType.APPLICATION_JSON).content(body);
        return (token == null ? request : request.header(TOKEN_HEADER, token)).exchange();
    }

    private MvcTestResult overviewRequest(String shareCode) {
        return mvc.get().uri("/api/game-nights/{shareCode}", shareCode).exchange();
    }

    private static String body(MvcTestResult result) {
        try {
            return result.getResponse().getContentAsString(StandardCharsets.UTF_8);
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    private static <T> T read(MvcTestResult result, String path) {
        return JsonPath.read(body(result), path);
    }

    private static Session session(MvcTestResult result) {
        return new Session(read(result, "$.shareCode"), read(result, "$.participantId"), read(result, "$.token"));
    }

    private Session create(String title, String displayName) {
        MvcTestResult result = createRequest(json("title", title, "displayName", displayName));
        assertThat(result).hasStatus(201);
        return session(result);
    }

    private Session join(String shareCode, String displayName) {
        MvcTestResult result = joinRequest(shareCode, json("displayName", displayName));
        assertThat(result).hasStatus(201);
        return session(result);
    }

    private String addGame(Session caller, String name) {
        MvcTestResult result = addGameRequest(caller.shareCode(), caller.token(), json("name", name));
        assertThat(result).hasStatus(201);
        return read(result, "$.id");
    }

    private void vote(Session caller, String gameOptionId) {
        assertThat(voteRequest(caller.shareCode(), caller.token(), json("gameOptionId", gameOptionId))).hasStatus(204);
    }

    /** A JSON object of string properties, from alternating names and values. */
    private static String json(String... namesAndValues) {
        StringBuilder json = new StringBuilder("{");
        for (int i = 0; i < namesAndValues.length; i += 2) {
            if (i > 0) {
                json.append(',');
            }
            json.append('"').append(namesAndValues[i]).append("\":\"").append(namesAndValues[i + 1]).append('"');
        }
        return json.append('}').toString();
    }

    private static void assertProblem(MvcTestResult result, int status, String code) {
        assertThat(result).hasStatus(status);
        assertThat(result).hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON);
        assertThat(result).bodyJson().extractingPath("$.code").isEqualTo(code);
    }

    private static void assertInvalidInput(MvcTestResult result, String field) {
        assertProblem(result, 400, "INVALID_INPUT");
        assertThat(result).bodyJson().extractingPath("$.field").isEqualTo(field);
    }

    private static void assertInvalidToken(MvcTestResult result) {
        assertProblem(result, 401, "INVALID_PARTICIPANT_TOKEN");
        assertThat(result).headers().hasValue(HttpHeaders.WWW_AUTHENTICATE, "ParticipantToken");
    }

    private static String sha256Hex(String value) {
        try {
            return HexFormat.of().formatHex(
                    MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    /**
     * A share code in the generated format that no game night has, as seen by this test's transaction.
     * Candidates come from a fixed sequence, so the value is deterministic; the first free one is
     * returned. Call it after creating the test's game nights. Fails loudly if every candidate exists.
     */
    private String unusedShareCode() {
        for (int index = 0; index < UNUSED_SHARE_CODE_CANDIDATES; index++) {
            String candidate = shareCodeCandidate(index);
            assertThat(candidate).matches(SHARE_CODE_FORMAT);
            Long existing = jdbc.queryForObject("SELECT count(*) FROM game_night WHERE share_code = ?",
                    Long.class, candidate);
            if (existing != null && existing == 0) {
                return candidate;
            }
        }
        throw new IllegalStateException(
                "All " + UNUSED_SHARE_CODE_CANDIDATES + " unused-share-code candidates exist in the test database");
    }

    /** Candidate {@code index}: "ZZZZZZZ" followed by the index as three base-31 digits of the alphabet. */
    private static String shareCodeCandidate(int index) {
        int base = SHARE_CODE_ALPHABET.length();
        StringBuilder suffix = new StringBuilder();
        for (int digit = 0, rest = index; digit < 3; digit++, rest /= base) {
            suffix.insert(0, SHARE_CODE_ALPHABET.charAt(rest % base));
        }
        return "ZZZZZZZ" + suffix;
    }

    /** Number of rows in a table; {@code table} is a fixed name from this class, never request data. */
    private long count(String table) {
        return jdbc.queryForObject("SELECT count(*) FROM " + table, Long.class);
    }

    private void setCreatedAt(String table, String id, int minute) {
        jdbc.update("UPDATE " + table + " SET created_at = ? WHERE id = ?",
                OffsetDateTime.of(2026, 1, 1, 18, minute, 0, 0, ZoneOffset.UTC), UUID.fromString(id));
    }

    // ---------------------------------------------------------------- POST /api/game-nights

    @Test
    @DisplayName("creating a game night gives 201, a Location, no-store, and the creator's session with a raw token")
    void createGameNight() {
        MvcTestResult result = createRequest(json("title", "  Friday games ", "displayName", " Alice "));

        assertThat(result).hasStatus(201);
        assertThat(result).hasContentTypeCompatibleWith(MediaType.APPLICATION_JSON);
        String shareCode = read(result, "$.shareCode");
        assertThat(shareCode).matches(SHARE_CODE_FORMAT);
        assertThat(result).headers().hasValue(HttpHeaders.LOCATION, "http://localhost/api/game-nights/" + shareCode);
        assertThat(result).headers().hasValue(HttpHeaders.CACHE_CONTROL, "no-store");
        assertThat(result).bodyJson().extractingPath("$.displayName").isEqualTo("Alice");
        assertThat((String) read(result, "$.participantId")).satisfies(id -> UUID.fromString(id));
        assertThat((String) read(result, "$.token")).matches("[A-Za-z0-9_-]{43}");

        MvcTestResult overview = overviewRequest(shareCode);
        assertThat(overview).bodyJson().extractingPath("$.title").isEqualTo("Friday games");
        assertThat(overview).bodyJson().extractingPath("$.participants[*].displayName").isEqualTo(List.of("Alice"));
    }

    @Test
    @DisplayName("a missing, blank or too long title or display name gives 400 INVALID_INPUT with the property as field")
    void createInvalidInput() {
        assertInvalidInput(createRequest(json("displayName", "Alice")), "title");
        assertInvalidInput(createRequest(json("title", "   ", "displayName", "Alice")), "title");
        assertInvalidInput(createRequest(json("title", "x".repeat(101), "displayName", "Alice")), "title");
        assertInvalidInput(createRequest(json("title", "Friday games")), "displayName");
        assertInvalidInput(createRequest("{\"title\":\"Friday games\",\"displayName\":null}"), "displayName");
        assertInvalidInput(createRequest(json("title", "Friday games", "displayName", "a".repeat(41))), "displayName");
    }

    @Test
    @DisplayName("malformed JSON, a missing body or a JSON null body gives 400 INVALID_REQUEST")
    void createMalformedRequest() {
        assertProblem(createRequest("{\"title\": "), 400, "INVALID_REQUEST");
        assertProblem(createRequest(""), 400, "INVALID_REQUEST");
        assertProblem(createRequest("null"), 400, "INVALID_REQUEST");
    }

    @Test
    @DisplayName("a non-JSON content type gives 415 UNSUPPORTED_MEDIA_TYPE")
    void createUnsupportedMediaType() {
        MvcTestResult result = mvc.post().uri("/api/game-nights").contentType(MediaType.TEXT_PLAIN)
                .content("Friday games").exchange();

        assertProblem(result, 415, "UNSUPPORTED_MEDIA_TYPE");
    }

    // ---------------------------------------------------------------- JSON behavior
    // Numbers and booleans for String properties are rejected by JacksonConfiguration; the other
    // behavior pinned here is the Spring Boot 4.2 / Jackson 3 default, so that a change is noticed.

    @Test
    @DisplayName("a JSON number, decimal or boolean for a String property gives 400 INVALID_REQUEST and creates nothing")
    void scalarForStringRejectedOnCreate() {
        long gameNights = count("game_night");
        long participants = count("participant");

        for (String body : List.of(
                "{\"title\": 123, \"displayName\": \"Alice\"}",
                "{\"title\": 1.5, \"displayName\": \"Alice\"}",
                "{\"title\": true, \"displayName\": \"Alice\"}",
                "{\"title\": \"Friday games\", \"displayName\": 123}")) {
            MvcTestResult result = createRequest(body);
            assertProblem(result, 400, "INVALID_REQUEST");
            assertThat(result).bodyJson().doesNotHavePath("$.field");
        }

        assertThat(count("game_night")).isEqualTo(gameNights);
        assertThat(count("participant")).isEqualTo(participants);
    }

    @Test
    @DisplayName("joining and adding a game also reject a non-string name with 400 INVALID_REQUEST and create nothing")
    void scalarForStringRejectedOnJoinAndAddGame() {
        Session alice = create("Friday games", "Alice");
        long participants = count("participant");
        long gameOptions = count("game_option");

        assertProblem(joinRequest(alice.shareCode(), "{\"displayName\": 42}"), 400, "INVALID_REQUEST");
        assertProblem(joinRequest(alice.shareCode(), "{\"displayName\": false}"), 400, "INVALID_REQUEST");
        assertProblem(addGameRequest(alice.shareCode(), alice.token(), "{\"name\": 7.5}"), 400, "INVALID_REQUEST");
        assertProblem(addGameRequest(alice.shareCode(), alice.token(), "{\"name\": true}"), 400, "INVALID_REQUEST");

        assertThat(count("participant")).isEqualTo(participants);
        assertThat(count("game_option")).isEqualTo(gameOptions);
    }

    @Test
    @DisplayName("a JSON object or array for a String property gives 400 INVALID_REQUEST")
    void structuredValueForString() {
        assertProblem(createRequest("{\"title\": {\"a\": 1}, \"displayName\": \"Alice\"}"), 400, "INVALID_REQUEST");
        assertProblem(createRequest("{\"title\": [\"Friday games\"], \"displayName\": \"Alice\"}"),
                400, "INVALID_REQUEST");
    }

    @Test
    @DisplayName("current default: unknown JSON properties are ignored")
    void unknownPropertiesIgnored() {
        assertThat(createRequest("{\"title\": \"Friday games\", \"displayName\": \"Alice\", \"unexpected\": 1}"))
                .hasStatus(201);
    }

    @Test
    @DisplayName("timestamps are ISO-8601 strings in UTC")
    void isoTimestamps() {
        Session alice = create("Friday games", "Alice");

        MvcTestResult overview = overviewRequest(alice.shareCode());

        assertThat((String) read(overview, "$.createdAt")).matches(ISO_INSTANT);
        assertThat((String) read(overview, "$.participants[0].joinedAt")).matches(ISO_INSTANT);
    }

    // ---------------------------------------------------------------- GET /api/game-nights/{shareCode}

    @Test
    @DisplayName("the public overview needs no token and has participants, options with totals and the winner")
    void overview() {
        Session alice = create("Friday games", "Alice");
        Session bob = join(alice.shareCode(), "Bob");
        Session carol = join(alice.shareCode(), "Carol");
        String catan = addGame(alice, "Catan");
        String azul = addGame(bob, "Azul");
        vote(alice, catan);
        vote(bob, catan);
        vote(carol, azul);

        MvcTestResult result = overviewRequest(alice.shareCode());

        assertThat(result).hasStatus(200);
        assertThat(result).hasContentTypeCompatibleWith(MediaType.APPLICATION_JSON);
        assertThat(result).bodyJson().extractingPath("$.shareCode").isEqualTo(alice.shareCode());
        assertThat(result).bodyJson().extractingPath("$.title").isEqualTo("Friday games");
        // Same transaction, same created_at: order is by id here (ordering is covered by overviewOrdering).
        assertThat(result).bodyJson().extractingPath("$.participants[*].id").asArray()
                .containsExactlyInAnyOrder(alice.participantId(), bob.participantId(), carol.participantId());
        assertThat(result).bodyJson().extractingPath("$.totalVotes").isEqualTo(3);
        assertThat(result).bodyJson().extractingPath("$.gameOptions[?(@.name == 'Catan')].voteCount").isEqualTo(List.of(2));
        assertThat(result).bodyJson().extractingPath("$.gameOptions[?(@.name == 'Azul')].voteCount").isEqualTo(List.of(1));
        assertThat(result).bodyJson().extractingPath("$.gameOptions[?(@.name == 'Azul')].addedByDisplayName")
                .isEqualTo(List.of("Bob"));
        assertThat(result).bodyJson().extractingPath("$.winners[*].id").isEqualTo(List.of(catan));
        assertThat(result).bodyJson().extractingPath("$.winners[0].name").isEqualTo("Catan");
        assertThat(result).bodyJson().extractingPath("$.winners[0].voteCount").isEqualTo(2);
    }

    @Test
    @DisplayName("the overview has the exact public shape: no tokens, hashes, internal ids or caller fields")
    void overviewShape() {
        Session alice = create("Friday games", "Alice");
        Session bob = join(alice.shareCode(), "Bob");
        vote(alice, addGame(alice, "Catan"));

        MvcTestResult result = overviewRequest(alice.shareCode());

        assertThat(result).bodyJson().extractingPath("$").asMap().containsOnlyKeys(
                "shareCode", "title", "createdAt", "participants", "gameOptions", "totalVotes", "winners");
        assertThat(result).bodyJson().extractingPath("$.participants[0]").asMap()
                .containsOnlyKeys("id", "displayName", "joinedAt");
        assertThat(result).bodyJson().extractingPath("$.gameOptions[0]").asMap()
                .containsOnlyKeys("id", "name", "addedById", "addedByDisplayName", "voteCount");
        for (Session participant : List.of(alice, bob)) {
            assertThat(result).bodyText().doesNotContain(participant.token())
                    .doesNotContain(sha256Hex(participant.token()));
        }
    }

    @Test
    @DisplayName("tied options are all winners, as full game-option objects in option order")
    void overviewTiedWinners() {
        Session alice = create("Friday games", "Alice");
        Session bob = join(alice.shareCode(), "Bob");
        String catan = addGame(alice, "Catan");
        String azul = addGame(alice, "Azul");
        setCreatedAt("game_option", catan, 1);
        setCreatedAt("game_option", azul, 2);
        vote(alice, azul);
        vote(bob, catan);

        MvcTestResult result = overviewRequest(alice.shareCode());

        assertThat(result).bodyJson().extractingPath("$.winners[*].name").isEqualTo(List.of("Catan", "Azul"));
        assertThat(result).bodyJson().extractingPath("$.winners[*].voteCount").isEqualTo(List.of(1, 1));
    }

    @Test
    @DisplayName("participants and game options are listed oldest first")
    void overviewOrdering() {
        Session alice = create("Friday games", "Alice");
        Session bob = join(alice.shareCode(), "Bob");
        String catan = addGame(alice, "Catan");
        String azul = addGame(alice, "Azul");
        setCreatedAt("participant", bob.participantId(), 1);
        setCreatedAt("participant", alice.participantId(), 2);
        setCreatedAt("game_option", azul, 1);
        setCreatedAt("game_option", catan, 2);

        MvcTestResult result = overviewRequest(alice.shareCode());

        assertThat(result).bodyJson().extractingPath("$.participants[*].displayName").isEqualTo(List.of("Bob", "Alice"));
        assertThat(result).bodyJson().extractingPath("$.gameOptions[*].name").isEqualTo(List.of("Azul", "Catan"));
    }

    @Test
    @DisplayName("a new game night's overview has no options, no votes and no winners")
    void overviewEmpty() {
        Session alice = create("Friday games", "Alice");

        MvcTestResult result = overviewRequest(alice.shareCode());

        assertThat(result).bodyJson().extractingPath("$.gameOptions").isEqualTo(List.of());
        assertThat(result).bodyJson().extractingPath("$.totalVotes").isEqualTo(0);
        assertThat(result).bodyJson().extractingPath("$.winners").isEqualTo(List.of());
    }

    @Test
    @DisplayName("the share code is accepted in lower case and with surrounding spaces; a token is ignored")
    void overviewNormalizedShareCode() {
        Session alice = create("Friday games", "Alice");

        MvcTestResult result = mvc.get().uri("/api/game-nights/{shareCode}",
                        "  " + alice.shareCode().toLowerCase(Locale.ROOT) + " ")
                .header(TOKEN_HEADER, "not-a-valid-token").exchange();

        assertThat(result).hasStatus(200);
        assertThat(result).bodyJson().extractingPath("$.shareCode").isEqualTo(alice.shareCode());
    }

    @Test
    @DisplayName("an unknown share code gives 404 GAME_NIGHT_NOT_FOUND")
    void overviewUnknownShareCode() {
        assertProblem(overviewRequest(unusedShareCode()), 404, "GAME_NIGHT_NOT_FOUND");
    }

    // ---------------------------------------------------------------- POST /api/game-nights/{shareCode}/participants

    @Test
    @DisplayName("joining gives 201 with no-store, no Location, and a session whose token works")
    void joinGameNight() {
        Session alice = create("Friday games", "Alice");

        MvcTestResult result = joinRequest(alice.shareCode().toLowerCase(Locale.ROOT), json("displayName", " Bob "));

        assertThat(result).hasStatus(201);
        assertThat(result).headers().hasValue(HttpHeaders.CACHE_CONTROL, "no-store");
        assertThat(result).headers().doesNotContainHeader(HttpHeaders.LOCATION);
        assertThat(result).bodyJson().extractingPath("$.shareCode").isEqualTo(alice.shareCode());
        assertThat(result).bodyJson().extractingPath("$.displayName").isEqualTo("Bob");
        Session bob = session(result);
        assertThat(bob.token()).matches("[A-Za-z0-9_-]{43}").isNotEqualTo(alice.token());
        assertThat(addGameRequest(alice.shareCode(), bob.token(), json("name", "Azul"))).hasStatus(201);
    }

    @Test
    @DisplayName("an invalid display name gives 400 INVALID_INPUT; it is checked before the share code")
    void joinInvalidDisplayName() {
        Session alice = create("Friday games", "Alice");

        assertInvalidInput(joinRequest(alice.shareCode(), "{}"), "displayName");
        assertInvalidInput(joinRequest(alice.shareCode(), json("displayName", " ")), "displayName");
        assertInvalidInput(joinRequest(alice.shareCode(), json("displayName", "a".repeat(41))), "displayName");
        assertInvalidInput(joinRequest(unusedShareCode(), json("displayName", " ")), "displayName");
    }

    @Test
    @DisplayName("joining an unknown game night gives 404 GAME_NIGHT_NOT_FOUND")
    void joinUnknownGameNight() {
        assertProblem(joinRequest(unusedShareCode(), json("displayName", "Bob")), 404, "GAME_NIGHT_NOT_FOUND");
    }

    @Test
    @DisplayName("the same display name in another game night is allowed")
    void joinSameNameInAnotherNight() {
        create("Friday games", "Alice");
        Session other = create("Saturday games", "Bob");

        assertThat(joinRequest(other.shareCode(), json("displayName", "Alice"))).hasStatus(201);
    }

    @Test
    @DisplayName("a display name already used in the game night gives 409 DISPLAY_NAME_TAKEN, not retryable")
    void joinDuplicateDisplayName() {
        Session alice = create("Friday games", "Alice");

        // Last database call: the unique-index violation aborts the transaction.
        MvcTestResult result = joinRequest(alice.shareCode(), json("displayName", "Alice"));

        assertProblem(result, 409, "DISPLAY_NAME_TAKEN");
        assertThat(result).bodyJson().extractingPath("$.retryable").isEqualTo(false);
        assertThat(result).bodyJson().doesNotHavePath("$.field");
    }

    @Test
    @DisplayName("a display name that differs only in case gives 409 DISPLAY_NAME_TAKEN")
    void joinDuplicateDisplayNameIgnoringCase() {
        Session alice = create("Friday games", "Alice");

        // Last database call: the unique-index violation aborts the transaction.
        assertProblem(joinRequest(alice.shareCode(), json("displayName", "ALICE")), 409, "DISPLAY_NAME_TAKEN");
    }

    // ---------------------------------------------------------------- POST /api/game-nights/{shareCode}/games

    @Test
    @DisplayName("adding a game gives 201 with the option credited to the caller, no votes, and no Location")
    void addGameOption() {
        Session alice = create("Friday games", "Alice");
        Session bob = join(alice.shareCode(), "Bob");

        MvcTestResult result = addGameRequest(alice.shareCode(), bob.token(), json("name", "  Catan "));

        assertThat(result).hasStatus(201);
        assertThat(result).headers().doesNotContainHeader(HttpHeaders.LOCATION);
        assertThat(result).bodyJson().extractingPath("$.name").isEqualTo("Catan");
        assertThat(result).bodyJson().extractingPath("$.addedById").isEqualTo(bob.participantId());
        assertThat(result).bodyJson().extractingPath("$.addedByDisplayName").isEqualTo("Bob");
        assertThat(result).bodyJson().extractingPath("$.voteCount").isEqualTo(0);
        String optionId = read(result, "$.id");
        assertThat(overviewRequest(alice.shareCode())).bodyJson().extractingPath("$.gameOptions[*].id")
                .isEqualTo(List.of(optionId));
    }

    @Test
    @DisplayName("a missing, blank, unknown or other-night token gives 401 with a WWW-Authenticate challenge")
    void addGameOptionInvalidToken() {
        Session alice = create("Friday games", "Alice");
        Session other = create("Saturday games", "Dave");

        for (String token : Arrays.asList(null, "", "   ", "not-a-token", other.token())) {
            assertInvalidToken(addGameRequest(alice.shareCode(), token, json("name", "Catan")));
        }
        assertThat(overviewRequest(alice.shareCode())).bodyJson().extractingPath("$.gameOptions").isEqualTo(List.of());
    }

    @Test
    @DisplayName("an invalid name gives 400 INVALID_INPUT with field name")
    void addGameOptionInvalidName() {
        Session alice = create("Friday games", "Alice");

        assertInvalidInput(addGameRequest(alice.shareCode(), alice.token(), "{}"), "name");
        assertInvalidInput(addGameRequest(alice.shareCode(), alice.token(), json("name", " ")), "name");
        assertInvalidInput(addGameRequest(alice.shareCode(), alice.token(), json("name", "x".repeat(101))), "name");
    }

    @Test
    @DisplayName("error order: unknown night beats a missing token (404); a bad token beats an invalid name (401)")
    void addGameOptionErrorOrder() {
        Session alice = create("Friday games", "Alice");

        assertProblem(addGameRequest(unusedShareCode(), null, json("name", "Catan")), 404, "GAME_NIGHT_NOT_FOUND");
        assertInvalidToken(addGameRequest(alice.shareCode(), "not-a-token", json("name", " ")));
        assertProblem(addGameRequest(alice.shareCode(), null, "{\"name\": "), 400, "INVALID_REQUEST");
    }

    @Test
    @DisplayName("a game name the night already has, ignoring case, gives 409 GAME_OPTION_NAME_TAKEN")
    void addGameOptionDuplicateName() {
        Session alice = create("Friday games", "Alice");
        addGame(alice, "Catan");

        // Last database call: the unique-index violation aborts the transaction.
        MvcTestResult result = addGameRequest(alice.shareCode(), alice.token(), json("name", "CATAN"));

        assertProblem(result, 409, "GAME_OPTION_NAME_TAKEN");
        assertThat(result).bodyJson().extractingPath("$.retryable").isEqualTo(false);
    }

    // ---------------------------------------------------------------- PUT /api/game-nights/{shareCode}/votes

    @Test
    @DisplayName("voting gives 204 with no body and counts the vote")
    void castVote() {
        Session alice = create("Friday games", "Alice");
        String catan = addGame(alice, "Catan");

        MvcTestResult result = voteRequest(alice.shareCode(), alice.token(), json("gameOptionId", catan));

        assertThat(result).hasStatus(204);
        assertThat(body(result)).isEmpty();
        MvcTestResult overview = overviewRequest(alice.shareCode());
        assertThat(overview).bodyJson().extractingPath("$.totalVotes").isEqualTo(1);
        assertThat(overview).bodyJson().extractingPath("$.gameOptions[0].voteCount").isEqualTo(1);
    }

    @Test
    @DisplayName("voting again moves the vote; repeating the same vote changes nothing")
    void changeVote() {
        Session alice = create("Friday games", "Alice");
        String catan = addGame(alice, "Catan");
        String azul = addGame(alice, "Azul");

        vote(alice, catan);
        vote(alice, azul);
        vote(alice, azul);

        MvcTestResult overview = overviewRequest(alice.shareCode());
        assertThat(overview).bodyJson().extractingPath("$.totalVotes").isEqualTo(1);
        assertThat(overview).bodyJson().extractingPath("$.gameOptions[?(@.name == 'Catan')].voteCount").isEqualTo(List.of(0));
        assertThat(overview).bodyJson().extractingPath("$.gameOptions[?(@.name == 'Azul')].voteCount").isEqualTo(List.of(1));
    }

    @Test
    @DisplayName("a missing or malformed gameOptionId gives 400 INVALID_REQUEST without a field, even without a token")
    void castVoteInvalidRequest() {
        Session alice = create("Friday games", "Alice");

        for (String body : List.of("{}", "{\"gameOptionId\": null}", json("gameOptionId", "not-a-uuid"), "{\"gameOptionId\": ")) {
            MvcTestResult result = voteRequest(alice.shareCode(), alice.token(), body);
            assertProblem(result, 400, "INVALID_REQUEST");
            assertThat(result).bodyJson().doesNotHavePath("$.field");
        }
        assertProblem(voteRequest(alice.shareCode(), null, "{}"), 400, "INVALID_REQUEST");
    }

    @Test
    @DisplayName("an unknown game option, or one from another night, gives 404 GAME_OPTION_NOT_FOUND")
    void castVoteUnknownOption() {
        Session alice = create("Friday games", "Alice");
        Session dave = create("Saturday games", "Dave");
        String otherNightOption = addGame(dave, "Carcassonne");

        assertProblem(voteRequest(alice.shareCode(), alice.token(), json("gameOptionId", UUID.randomUUID().toString())),
                404, "GAME_OPTION_NOT_FOUND");
        assertProblem(voteRequest(alice.shareCode(), alice.token(), json("gameOptionId", otherNightOption)),
                404, "GAME_OPTION_NOT_FOUND");
        assertThat(overviewRequest(alice.shareCode())).bodyJson().extractingPath("$.totalVotes").isEqualTo(0);
    }

    @Test
    @DisplayName("a missing, unknown or other-night token gives 401; an unknown night gives 404")
    void castVoteInvalidTokenOrNight() {
        Session alice = create("Friday games", "Alice");
        Session dave = create("Saturday games", "Dave");
        String catan = addGame(alice, "Catan");

        for (String token : Arrays.asList(null, "", "not-a-token", dave.token())) {
            assertInvalidToken(voteRequest(alice.shareCode(), token, json("gameOptionId", catan)));
        }
        assertProblem(voteRequest(unusedShareCode(), alice.token(), json("gameOptionId", catan)), 404, "GAME_NIGHT_NOT_FOUND");
        assertThat(overviewRequest(alice.shareCode())).bodyJson().extractingPath("$.totalVotes").isEqualTo(0);
    }

    @Test
    @DisplayName("a non-JSON content type gives 415, and an unsupported method gives 405")
    void castVoteMediaTypeAndMethod() {
        Session alice = create("Friday games", "Alice");

        assertProblem(mvc.put().uri("/api/game-nights/{shareCode}/votes", alice.shareCode())
                .header(TOKEN_HEADER, alice.token()).contentType(MediaType.TEXT_PLAIN).content("x").exchange(),
                415, "UNSUPPORTED_MEDIA_TYPE");
        assertProblem(mvc.post().uri("/api/game-nights/{shareCode}/votes", alice.shareCode())
                .contentType(MediaType.APPLICATION_JSON).content("{}").exchange(),
                405, "METHOD_NOT_ALLOWED");
    }
}
