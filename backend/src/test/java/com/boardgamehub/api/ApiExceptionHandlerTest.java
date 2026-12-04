package com.boardgamehub.api;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.boardgamehub.service.ConflictException;
import com.boardgamehub.service.InvalidInputException;
import com.boardgamehub.service.InvalidParticipantTokenException;
import com.boardgamehub.service.NotFoundException;

/**
 * {@link ApiExceptionHandler}, through a test-only controller whose endpoints throw each exception.
 *
 * <p>A web-layer slice: no database, JPA or services are loaded. {@link ThrowingController} is nested
 * in this test class, so Spring Boot's test type filter keeps it out of every other application
 * context; {@link Import} registers it here.
 */
@WebMvcTest(controllers = ApiExceptionHandlerTest.ThrowingController.class)
@Import(ApiExceptionHandlerTest.ThrowingController.class)
class ApiExceptionHandlerTest {

    private static final String SECRET = "secret-internal-detail: SELECT * FROM participant";
    private static final String TOKEN = "Zm9vYmFyLXRva2VuLXRoYXQtbXVzdC1uZXZlci1sZWFr";

    @Autowired
    MockMvcTester mvc;

    /** Asserts the parts every error response shares, and returns the result for further checks. */
    private static MvcTestResult assertProblem(MvcTestResult result, int status, String code, boolean retryable) {
        assertThat(result).hasStatus(status);
        assertThat(result).hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON);
        assertThat(result).bodyJson().extractingPath("$.status").isEqualTo(status);
        assertThat(result).bodyJson().extractingPath("$.code").isEqualTo(code);
        assertThat(result).bodyJson().extractingPath("$.retryable").isEqualTo(retryable);
        assertThat(result).bodyJson().doesNotHavePath("$.properties");
        return result;
    }

    // ---------------------------------------------------------------- service exceptions

    @Test
    @DisplayName("InvalidInputException gives 400 INVALID_INPUT with the field and the exception's message")
    void invalidInput() {
        MvcTestResult result = assertProblem(mvc.get().uri("/test/invalid-input").exchange(), 400, "INVALID_INPUT", false);

        assertThat(result).bodyJson().extractingPath("$.field").isEqualTo("displayName");
        assertThat(result).bodyJson().extractingPath("$.detail").isEqualTo("displayName must not be blank");
    }

    @Test
    @DisplayName("InvalidParticipantTokenException gives 401 INVALID_PARTICIPANT_TOKEN with a WWW-Authenticate challenge")
    void invalidParticipantToken() {
        MvcTestResult result = assertProblem(
                mvc.get().uri("/test/invalid-token").header("X-Participant-Token", TOKEN).exchange(),
                401, "INVALID_PARTICIPANT_TOKEN", false);

        assertThat(result).headers().hasValue(HttpHeaders.WWW_AUTHENTICATE, "ParticipantToken");
        assertThat(result).bodyJson().extractingPath("$.detail").isEqualTo("Invalid participant token");
        assertThat(result).bodyJson().doesNotHavePath("$.field");
        assertThat(result).bodyText().doesNotContain(TOKEN);
    }

    @ParameterizedTest
    @CsvSource({
            "GAME_NIGHT,  GAME_NIGHT_NOT_FOUND,  Game night not found",
            "GAME_OPTION, GAME_OPTION_NOT_FOUND, Game option not found"})
    @DisplayName("NotFoundException gives 404 with a code for its resource")
    void notFound(String resource, String code, String message) {
        MvcTestResult result = assertProblem(mvc.get().uri("/test/not-found/{resource}", resource).exchange(),
                404, code, false);

        assertThat(result).bodyJson().extractingPath("$.detail").isEqualTo(message);
        assertThat(result).bodyJson().doesNotHavePath("$.field");
    }

    @ParameterizedTest
    @CsvSource({
            "DISPLAY_NAME_TAKEN,     false",
            "GAME_OPTION_NAME_TAKEN, false",
            "VOTE_CONFLICT,          true",
            "SHARE_CODE_TAKEN,       true"})
    @DisplayName("ConflictException gives 409 with its reason as the code; only concurrency conflicts are retryable")
    void conflict(String reason, boolean retryable) {
        MvcTestResult result = assertProblem(mvc.get().uri("/test/conflict/{reason}", reason).exchange(),
                409, reason, retryable);

        assertThat(result).bodyJson().extractingPath("$.detail").isEqualTo("Conflict: " + reason);
        assertThat(result).bodyJson().doesNotHavePath("$.field");
    }

    // ---------------------------------------------------------------- unexpected exceptions

    @ParameterizedTest
    @CsvSource({"/test/runtime", "/test/data-integrity", "/test/illegal-state"})
    @DisplayName("an unexpected exception gives 500 INTERNAL_ERROR with a fixed detail and no internal message or token")
    void unexpected(String path) {
        MvcTestResult result = assertProblem(mvc.get().uri(path).header("X-Participant-Token", TOKEN).exchange(),
                500, "INTERNAL_ERROR", false);

        assertThat(result).bodyJson().extractingPath("$.detail").isEqualTo(ApiExceptionHandler.INTERNAL_ERROR_DETAIL);
        assertThat(result).bodyText()
                .doesNotContain("secret").doesNotContain("SELECT").doesNotContain(TOKEN)
                .doesNotContain("Exception").doesNotContain("at com.");
    }

    @Test
    @DisplayName("a 500 that Spring MVC raises itself also gets INTERNAL_ERROR and the fixed detail")
    void springInternalError() {
        MvcTestResult result = assertProblem(mvc.get().uri("/test/missing-path-variable").exchange(),
                500, "INTERNAL_ERROR", false);

        assertThat(result).bodyJson().extractingPath("$.detail").isEqualTo(ApiExceptionHandler.INTERNAL_ERROR_DETAIL);
    }

    // ---------------------------------------------------------------- malformed requests

    @Test
    @DisplayName("malformed JSON gives 400 INVALID_REQUEST without parser details")
    void malformedJson() {
        MvcTestResult result = assertProblem(
                mvc.post().uri("/test/vote").contentType(MediaType.APPLICATION_JSON).content("{\"gameOptionId\": ").exchange(),
                400, "INVALID_REQUEST", false);

        assertThat(result).bodyJson().doesNotHavePath("$.field");
        assertThat(result).bodyText().doesNotContain("jackson").doesNotContain("line:");
    }

    @Test
    @DisplayName("a malformed UUID in the JSON body gives 400 INVALID_REQUEST")
    void malformedUuidInBody() {
        MvcTestResult result = assertProblem(
                mvc.post().uri("/test/vote").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"gameOptionId\": \"not-a-uuid\"}").exchange(),
                400, "INVALID_REQUEST", false);

        assertThat(result).bodyText().doesNotContain("not-a-uuid");
    }

    @Test
    @DisplayName("a malformed UUID in the path gives 400 INVALID_REQUEST with a fixed detail that does not echo the value")
    void malformedUuidInPath() {
        MvcTestResult result = assertProblem(mvc.get().uri("/test/options/not-a-uuid").exchange(),
                400, "INVALID_REQUEST", false);

        assertThat(result).bodyJson().extractingPath("$.detail").isEqualTo(ApiExceptionHandler.TYPE_MISMATCH_DETAIL);
        assertThat(result).bodyText().doesNotContain("not-a-uuid");
    }

    @Test
    @DisplayName("a bean validation failure gives 400 INVALID_REQUEST without a field")
    void beanValidation() {
        MvcTestResult result = assertProblem(
                mvc.post().uri("/test/vote").contentType(MediaType.APPLICATION_JSON).content("{}").exchange(),
                400, "INVALID_REQUEST", false);

        assertThat(result).bodyJson().doesNotHavePath("$.field");
    }

    @Test
    @DisplayName("a valid request passes through untouched")
    void validRequest() {
        assertThat(mvc.post().uri("/test/vote").contentType(MediaType.APPLICATION_JSON)
                .content("{\"gameOptionId\": \"" + UUID.randomUUID() + "\"}").exchange())
                .hasStatus(204);
    }

    // ---------------------------------------------------------------- Spring MVC's own errors

    @Test
    @DisplayName("an unknown URL gives 404 NOT_FOUND")
    void unknownUrl() {
        assertProblem(mvc.get().uri("/test/no-such-endpoint").exchange(), 404, "NOT_FOUND", false);
    }

    @Test
    @DisplayName("an unsupported method gives 405 METHOD_NOT_ALLOWED and keeps Spring's Allow header")
    void methodNotAllowed() {
        MvcTestResult result = assertProblem(mvc.delete().uri("/test/vote").exchange(), 405, "METHOD_NOT_ALLOWED", false);

        assertThat(result).headers().hasValue(HttpHeaders.ALLOW, "POST");
    }

    @Test
    @DisplayName("an unacceptable Accept header gives 406 NOT_ACCEPTABLE")
    void notAcceptable() {
        assertProblem(mvc.get().uri("/test/json-only").accept(MediaType.APPLICATION_XML).exchange(),
                406, "NOT_ACCEPTABLE", false);
    }

    @Test
    @DisplayName("an unsupported content type gives 415 UNSUPPORTED_MEDIA_TYPE and keeps Spring's Accept header")
    void unsupportedMediaType() {
        MvcTestResult result = assertProblem(
                mvc.post().uri("/test/vote").contentType(MediaType.TEXT_PLAIN).content("hello").exchange(),
                415, "UNSUPPORTED_MEDIA_TYPE", false);

        assertThat(result).headers().containsHeader(HttpHeaders.ACCEPT);
    }

    // ---------------------------------------------------------------- test-only controller

    record VoteBody(@NotNull UUID gameOptionId) {
    }

    @RestController
    @RequestMapping("/test")
    static class ThrowingController {

        @GetMapping(path = "/json-only", produces = MediaType.APPLICATION_JSON_VALUE)
        VoteBody jsonOnly() {
            return new VoteBody(UUID.randomUUID());
        }

        @GetMapping("/invalid-input")
        void invalidInput() {
            throw new InvalidInputException("displayName", "displayName must not be blank");
        }

        @GetMapping("/invalid-token")
        void invalidToken() {
            throw new InvalidParticipantTokenException();
        }

        @GetMapping("/not-found/{resource}")
        void notFound(@PathVariable NotFoundException.Resource resource) {
            String message = resource == NotFoundException.Resource.GAME_NIGHT
                    ? "Game night not found" : "Game option not found";
            throw new NotFoundException(resource, message);
        }

        @GetMapping("/conflict/{reason}")
        void conflict(@PathVariable ConflictException.Reason reason) {
            throw new ConflictException(reason, "Conflict: " + reason);
        }

        @GetMapping("/runtime")
        void runtime() {
            throw new RuntimeException(SECRET);
        }

        @GetMapping("/data-integrity")
        void dataIntegrity() {
            throw new DataIntegrityViolationException(SECRET);
        }

        @GetMapping("/illegal-state")
        void illegalState() {
            throw new IllegalStateException(SECRET);
        }

        /** The template has no {id}, so Spring MVC raises MissingPathVariableException (a 500). */
        @GetMapping("/missing-path-variable")
        void missingPathVariable(@PathVariable("id") String id) {
        }

        @GetMapping("/options/{id}")
        void option(@PathVariable UUID id) {
        }

        @PostMapping(path = "/vote", consumes = MediaType.APPLICATION_JSON_VALUE)
        @ResponseStatus(HttpStatus.NO_CONTENT)
        void vote(@Valid @RequestBody VoteBody body) {
        }
    }
}
