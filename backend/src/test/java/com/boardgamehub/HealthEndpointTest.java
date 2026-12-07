package com.boardgamehub;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/**
 * The public Actuator surface configured in {@code application.yml}: only the health endpoint
 * (with its liveness and readiness groups), read-only, showing a status and nothing else.
 *
 * <p>Runs the full application against the PostgreSQL test database, so the real database health
 * check reports UP. {@link HealthEndpointDatabaseDownTest} covers a failing database.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class HealthEndpointTest {

    /**
     * The root health response. With probes enabled, Spring Boot always lists the group names next
     * to the status; they are fixed and reveal nothing about the infrastructure.
     */
    static final String SYSTEM_UP = """
            {"status": "UP", "groups": ["liveness", "readiness"]}""";
    static final String UP = """
            {"status": "UP"}""";

    /** Text that only appears if components or details leak. */
    static final String[] LEAK_MARKERS = {
            "components", "details", "db", "diskSpace", "ping", "PostgreSQL", "validationQuery",
            "livenessState", "readinessState"};

    @Autowired
    MockMvcTester mvc;

    static void assertExactly(MvcTestResult result, int status, String json) {
        assertThat(result).hasStatus(status);
        assertThat(result).bodyJson().isStrictlyEqualTo(json);
        assertThat(result).bodyText().doesNotContain(LEAK_MARKERS);
    }

    // ---------------------------------------------------------------- health

    @Test
    @DisplayName("GET /actuator/health gives 200 with the status only")
    void healthIsUp() {
        assertExactly(mvc.get().uri("/actuator/health").exchange(), 200, SYSTEM_UP);
    }

    @Test
    @DisplayName("GET /actuator/health/liveness gives 200 with the status only")
    void livenessIsUp() {
        assertExactly(mvc.get().uri("/actuator/health/liveness").exchange(), 200, UP);
    }

    @Test
    @DisplayName("GET /actuator/health/readiness gives 200 with the status only")
    void readinessIsUp() {
        assertExactly(mvc.get().uri("/actuator/health/readiness").exchange(), 200, UP);
    }

    // ---------------------------------------------------------------- hidden components

    @ParameterizedTest(name = "GET {0} gives 404")
    @ValueSource(strings = {
            "/actuator/health/db",
            "/actuator/health/diskSpace",
            "/actuator/health/ping",
            "/actuator/health/readiness/db",
            "/actuator/health/liveness/livenessState"})
    @DisplayName("component paths are not accessible")
    void componentPathsAreHidden(String path) {
        MvcTestResult result = mvc.get().uri(path).exchange();

        assertThat(result).hasStatus(404);
        assertThat(result).bodyText().doesNotContain("UP", "PostgreSQL", "validationQuery");
    }

    // ---------------------------------------------------------------- everything else

    @ParameterizedTest(name = "GET /actuator/{0} gives 404")
    @ValueSource(strings = {
            "beans", "env", "configprops", "metrics", "mappings", "conditions", "info", "loggers",
            "heapdump", "threaddump", "scheduledtasks", "caches", "flyway", "startup", "sbom", "shutdown"})
    @DisplayName("other Actuator endpoints are not accessible")
    void otherEndpointsAreNotAccessible(String id) {
        assertThat(mvc.get().uri("/actuator/{id}", id).exchange()).hasStatus(404);
    }

    @Test
    @DisplayName("POST /actuator/shutdown gives 404")
    void shutdownIsNotAccessible() {
        assertThat(mvc.post().uri("/actuator/shutdown").exchange()).hasStatus(404);
    }

    @Test
    @DisplayName("GET /actuator (the links page) gives 404")
    void linksPageIsDisabled() {
        MvcTestResult result = mvc.get().uri("/actuator").exchange();

        assertThat(result).hasStatus(404);
        assertThat(result).bodyText().doesNotContain("_links", "href");
    }

    @Test
    @DisplayName("POST /actuator/health gives 405")
    void postIsRejected() {
        MvcTestResult result = mvc.post().uri("/actuator/health").exchange();

        assertThat(result).hasStatus(405);
        assertThat(result).bodyText().doesNotContain("UP");
    }
}
