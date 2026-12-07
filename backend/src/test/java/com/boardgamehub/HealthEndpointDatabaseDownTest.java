package com.boardgamehub;

import static com.boardgamehub.HealthEndpointTest.UP;
import static com.boardgamehub.HealthEndpointTest.assertExactly;
import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.HealthIndicator;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/**
 * The health endpoint when the database check fails, without stopping PostgreSQL.
 *
 * <p>Spring Boot creates its database health contributor only if no bean named
 * {@code dbHealthContributor} exists, so {@link DatabaseDown} replaces it, under the same component
 * name {@code db}, with one that always reports DOWN. Its detail mimics a connection error and must
 * never appear in a response. The application itself still starts against the test database.
 */
@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
class HealthEndpointDatabaseDownTest {

    private static final String ERROR_DETAIL = "simulated: connection refused to db.internal:5432";

    private static final String SYSTEM_DOWN = """
            {"status": "DOWN", "groups": ["liveness", "readiness"]}""";
    private static final String DOWN = """
            {"status": "DOWN"}""";

    @TestConfiguration(proxyBeanMethods = false)
    static class DatabaseDown {

        @Bean
        HealthIndicator dbHealthContributor() {
            return () -> Health.down().withDetail("error", ERROR_DETAIL).build();
        }
    }

    @Autowired
    MockMvcTester mvc;

    private static void assertNoErrorDetail(MvcTestResult result) {
        assertThat(result).bodyText().doesNotContain("simulated", "db.internal", "5432", "error");
    }

    @Test
    @DisplayName("GET /actuator/health gives 503 with the status only")
    void healthIsDown() {
        MvcTestResult result = mvc.get().uri("/actuator/health").exchange();

        assertExactly(result, 503, SYSTEM_DOWN);
        assertNoErrorDetail(result);
    }

    @Test
    @DisplayName("GET /actuator/health/readiness gives 503: readiness includes the database")
    void readinessIsDown() {
        MvcTestResult result = mvc.get().uri("/actuator/health/readiness").exchange();

        assertExactly(result, 503, DOWN);
        assertNoErrorDetail(result);
    }

    @Test
    @DisplayName("GET /actuator/health/liveness stays 200: liveness does not depend on the database")
    void livenessIsUp() {
        assertExactly(mvc.get().uri("/actuator/health/liveness").exchange(), 200, UP);
    }

    @Test
    @DisplayName("GET /actuator/health/db stays hidden while the database is down")
    void dbComponentIsHidden() {
        MvcTestResult result = mvc.get().uri("/actuator/health/db").exchange();

        assertThat(result).hasStatus(404);
        assertNoErrorDetail(result);
    }
}
