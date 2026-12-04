package com.boardgamehub.api;

import org.jspecify.annotations.Nullable;
import org.springframework.beans.TypeMismatchException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler;

import com.boardgamehub.service.ConflictException;
import com.boardgamehub.service.InvalidInputException;
import com.boardgamehub.service.InvalidParticipantTokenException;
import com.boardgamehub.service.NotFoundException;

/**
 * Turns every exception that escapes a controller into an RFC 9457 problem detail
 * ({@code application/problem+json}).
 *
 * <p>Every response has two extra properties: {@code code}, a stable machine-readable error code, and
 * {@code retryable}, true only when repeating the same request may succeed ({@code SHARE_CODE_TAKEN}
 * and {@code VOTE_CONFLICT}). Input errors from the service layer also have {@code field}.
 *
 * <ul>
 *   <li>Service exceptions map to 400 {@code INVALID_INPUT}, 401 {@code INVALID_PARTICIPANT_TOKEN},
 *       404 {@code GAME_NIGHT_NOT_FOUND} / {@code GAME_OPTION_NOT_FOUND} and 409 with the
 *       {@link ConflictException.Reason} name. Their messages are written for users, so they become
 *       the {@code detail}.
 *   <li>Spring MVC's own exceptions keep the status and headers {@link ResponseEntityExceptionHandler}
 *       gives them (for example {@code Allow} on 405); only {@code code} and {@code retryable} are
 *       added, and a few details are replaced (see {@link #handleExceptionInternal}).
 *   <li>Anything else is a 500 {@code INTERNAL_ERROR} with a fixed detail. The exception is logged
 *       on the server and its message never reaches the client: it may contain SQL or stored values.
 * </ul>
 */
@RestControllerAdvice
public class ApiExceptionHandler extends ResponseEntityExceptionHandler {

    static final String CODE = "code";
    static final String FIELD = "field";
    static final String RETRYABLE = "retryable";

    /** The 401 challenge; participants authenticate with the {@code X-Participant-Token} header. */
    static final String PARTICIPANT_TOKEN_CHALLENGE = "ParticipantToken";

    static final String INTERNAL_ERROR_DETAIL = "An unexpected error occurred.";
    /** Replaces Spring's type-mismatch detail, which repeats the rejected value. */
    static final String TYPE_MISMATCH_DETAIL = "A request value has an invalid format.";

    @ExceptionHandler(InvalidInputException.class)
    ResponseEntity<ProblemDetail> handleInvalidInput(InvalidInputException e) {
        ProblemDetail problem = problem(HttpStatus.BAD_REQUEST, "INVALID_INPUT", e.getMessage(), false);
        problem.setProperty(FIELD, e.field());
        return ResponseEntity.of(problem).build();
    }

    @ExceptionHandler(InvalidParticipantTokenException.class)
    ResponseEntity<ProblemDetail> handleInvalidParticipantToken(InvalidParticipantTokenException e) {
        ProblemDetail problem = problem(HttpStatus.UNAUTHORIZED, "INVALID_PARTICIPANT_TOKEN", e.getMessage(), false);
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .header(HttpHeaders.WWW_AUTHENTICATE, PARTICIPANT_TOKEN_CHALLENGE)
                .body(problem);
    }

    @ExceptionHandler(NotFoundException.class)
    ResponseEntity<ProblemDetail> handleNotFound(NotFoundException e) {
        String code = switch (e.resource()) {
            case GAME_NIGHT -> "GAME_NIGHT_NOT_FOUND";
            case GAME_OPTION -> "GAME_OPTION_NOT_FOUND";
        };
        return ResponseEntity.of(problem(HttpStatus.NOT_FOUND, code, e.getMessage(), false)).build();
    }

    @ExceptionHandler(ConflictException.class)
    ResponseEntity<ProblemDetail> handleConflict(ConflictException e) {
        boolean retryable = switch (e.reason()) {
            case SHARE_CODE_TAKEN, VOTE_CONFLICT -> true;
            case DISPLAY_NAME_TAKEN, GAME_OPTION_NAME_TAKEN -> false;
        };
        return ResponseEntity.of(problem(HttpStatus.CONFLICT, e.reason().name(), e.getMessage(), retryable)).build();
    }

    /**
     * Any exception no other handler matches. Spring MVC's own exceptions never reach this method:
     * the handlers inherited from {@link ResponseEntityExceptionHandler} match them more closely.
     */
    @ExceptionHandler(Exception.class)
    ResponseEntity<ProblemDetail> handleUnexpected(Exception e) {
        logger.error("Unexpected error while handling a request", e);
        return ResponseEntity.of(internalError()).build();
    }

    /**
     * Adds {@code code} and {@code retryable} to the problem details Spring MVC builds for its own
     * exceptions, keeping their status and headers. Every 400 becomes {@code INVALID_REQUEST}
     * (unreadable or malformed JSON, failed bean validation, a value of the wrong type), and every 5xx
     * becomes {@code INTERNAL_ERROR} with the fixed detail. A type mismatch gets a fixed detail because
     * Spring's repeats the rejected value.
     */
    @Override
    protected @Nullable ResponseEntity<Object> handleExceptionInternal(Exception ex, @Nullable Object body,
            HttpHeaders headers, HttpStatusCode statusCode, WebRequest request) {
        ResponseEntity<Object> response = super.handleExceptionInternal(ex, body, headers, statusCode, request);
        if (response == null || !(response.getBody() instanceof ProblemDetail problem)) {
            return response;
        }
        HttpStatusCode status = response.getStatusCode();
        if (status.is5xxServerError()) {
            logger.error("Unexpected error while handling a request", ex);
            problem.setDetail(INTERNAL_ERROR_DETAIL);
        } else if (ex instanceof TypeMismatchException) {
            problem.setDetail(TYPE_MISMATCH_DETAIL);
        }
        problem.setProperty(CODE, springErrorCode(status));
        problem.setProperty(RETRYABLE, false);
        return response;
    }

    private static String springErrorCode(HttpStatusCode status) {
        if (status.is5xxServerError()) {
            return "INTERNAL_ERROR";
        }
        HttpStatus known = HttpStatus.resolve(status.value());
        if (known == null) {
            return "ERROR";
        }
        return switch (known) {
            case BAD_REQUEST -> "INVALID_REQUEST";
            case NOT_FOUND -> "NOT_FOUND";
            case METHOD_NOT_ALLOWED -> "METHOD_NOT_ALLOWED";
            case NOT_ACCEPTABLE -> "NOT_ACCEPTABLE";
            case UNSUPPORTED_MEDIA_TYPE -> "UNSUPPORTED_MEDIA_TYPE";
            // Statuses this API does not produce today, such as 413; named after the status.
            default -> known.name();
        };
    }

    private static ProblemDetail internalError() {
        return problem(HttpStatus.INTERNAL_SERVER_ERROR, "INTERNAL_ERROR", INTERNAL_ERROR_DETAIL, false);
    }

    private static ProblemDetail problem(HttpStatus status, String code, String detail, boolean retryable) {
        ProblemDetail problem = ProblemDetail.forStatusAndDetail(status, detail);
        problem.setProperty(CODE, code);
        problem.setProperty(RETRYABLE, retryable);
        return problem;
    }
}
