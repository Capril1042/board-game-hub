package com.boardgamehub.web;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

import com.boardgamehub.api.ApiExceptionHandler;

/**
 * {@link SpaRoutesConfiguration}: which requests are forwarded to the frontend's {@code index.html},
 * and that everything else keeps its normal handling.
 *
 * <p>A web-layer slice: no database, JPA or services are loaded. Default filters are off, so no
 * application controller is loaded; {@link Import} adds only the configuration under test and
 * {@link ApiExceptionHandler}, which renders the error responses as in the running application.
 *
 * <p>MockMvc records a forward instead of performing it, so these tests check the routing decision.
 * No {@code index.html} is on the test classpath; serving the built file is checked when the
 * frontend is packaged into the jar.
 */
@WebMvcTest(useDefaultFilters = false)
@Import({SpaRoutesConfiguration.class, ApiExceptionHandler.class})
class SpaRoutesConfigurationTest {

    private static final String INDEX_HTML = "/index.html";

    @Autowired
    MockMvcTester mvc;

    /** Asserts a problem+json error that was not forwarded to the frontend. */
    private static void assertNotForwardedProblem(MvcTestResult result, int status, String code) {
        assertThat(result).hasStatus(status);
        assertThat(result).hasForwardedUrl(null);
        assertThat(result).hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON);
        assertThat(result).bodyJson().extractingPath("$.code").isEqualTo(code);
    }

    // ---------------------------------------------------------------- forwarded

    @Test
    @DisplayName("GET /g/{shareCode} is forwarded to index.html")
    void gameNightRouteIsForwarded() {
        MvcTestResult result = mvc.get().uri("/g/ABC123").exchange();

        assertThat(result).hasStatusOk();
        assertThat(result).hasForwardedUrl(INDEX_HTML);
    }

    @Test
    @DisplayName("an invalid share code is still forwarded: the frontend validates it")
    void invalidShareCodeIsForwarded() {
        MvcTestResult result = mvc.get().uri("/g/not-a-valid-code").exchange();

        assertThat(result).hasStatusOk();
        assertThat(result).hasForwardedUrl(INDEX_HTML);
    }

    @Test
    @DisplayName("HEAD /g/{shareCode} is forwarded to index.html")
    void headIsForwarded() {
        MvcTestResult result = mvc.head().uri("/g/ABC123").exchange();

        assertThat(result).hasStatusOk();
        assertThat(result).hasForwardedUrl(INDEX_HTML);
    }

    // ---------------------------------------------------------------- not forwarded

    /**
     * The view controller rejects the method itself. Spring applies {@code @ControllerAdvice} only to
     * controller methods and static resources by default, so this 405 comes from Spring's default
     * resolver ({@code sendError} with an {@code Allow} header), not from {@link ApiExceptionHandler}.
     */
    @Test
    @DisplayName("POST /g/{shareCode} gives 405 with Allow: GET, HEAD")
    void postIsNotAllowed() {
        MvcTestResult result = mvc.post().uri("/g/ABC123").exchange();

        assertThat(result).hasStatus(405);
        assertThat(result).hasForwardedUrl(null);
        assertThat(result).headers().hasValue(HttpHeaders.ALLOW, "GET, HEAD");
    }

    @Test
    @DisplayName("a deeper path under /g gives 404 NOT_FOUND")
    void deeperPathIsNotForwarded() {
        assertNotForwardedProblem(mvc.get().uri("/g/ABC123/extra").exchange(), 404, "NOT_FOUND");
    }

    @Test
    @DisplayName("a missing API endpoint gives 404 NOT_FOUND")
    void missingApiEndpointIsNotForwarded() {
        assertNotForwardedProblem(mvc.get().uri("/api/no-such-endpoint").exchange(), 404, "NOT_FOUND");
    }

    @Test
    @DisplayName("/api/g/{shareCode} gives 404 NOT_FOUND")
    void apiPathShapedLikeGameNightRouteIsNotForwarded() {
        assertNotForwardedProblem(mvc.get().uri("/api/g/ABC123").exchange(), 404, "NOT_FOUND");
    }

    @Test
    @DisplayName("a missing static asset gives 404 NOT_FOUND")
    void missingAssetIsNotForwarded() {
        assertNotForwardedProblem(mvc.get().uri("/assets/missing.js").exchange(), 404, "NOT_FOUND");
    }
}
