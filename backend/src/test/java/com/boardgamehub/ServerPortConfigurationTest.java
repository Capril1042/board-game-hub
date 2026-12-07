package com.boardgamehub;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.context.properties.source.ConfigurationPropertySources;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.env.AbstractEnvironment;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.PropertySource;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.core.env.SystemEnvironmentPropertySource;
import org.springframework.core.io.ClassPathResource;

/**
 * The precedence of {@code server.port} in {@code application.yml}: SERVER_PORT, then PORT, then 8080.
 *
 * <p>Binds the real {@code application.yml} the way Spring Boot does: simulated environment variables
 * in a {@link SystemEnvironmentPropertySource} ranked above the file, with relaxed binding attached,
 * and placeholders resolved by the {@link Binder}. The environment starts empty, so the real process
 * environment (which may hold SERVER_PORT from {@code .env}) is neither read nor changed. No Spring
 * context or database is needed.
 */
class ServerPortConfigurationTest {

    private static int boundPort(Map<String, Object> environmentVariables) throws IOException {
        // An environment without the default system property and system environment sources.
        ConfigurableEnvironment environment = new AbstractEnvironment() {
        };
        for (PropertySource<?> source : new YamlPropertySourceLoader()
                .load("application.yml", new ClassPathResource("application.yml"))) {
            environment.getPropertySources().addLast(source);
        }
        environment.getPropertySources().addFirst(new SystemEnvironmentPropertySource(
                StandardEnvironment.SYSTEM_ENVIRONMENT_PROPERTY_SOURCE_NAME, environmentVariables));
        ConfigurationPropertySources.attach(environment);
        return Binder.get(environment).bind("server.port", Integer.class).get();
    }

    @Test
    @DisplayName("no SERVER_PORT or PORT gives 8080")
    void defaultPort() throws IOException {
        assertThat(boundPort(Map.of())).isEqualTo(8080);
    }

    @Test
    @DisplayName("PORT alone is used")
    void hostPort() throws IOException {
        assertThat(boundPort(Map.of("PORT", "10000"))).isEqualTo(10000);
    }

    @Test
    @DisplayName("SERVER_PORT alone is used")
    void serverPort() throws IOException {
        assertThat(boundPort(Map.of("SERVER_PORT", "9090"))).isEqualTo(9090);
    }

    @Test
    @DisplayName("SERVER_PORT wins over PORT")
    void serverPortWinsOverHostPort() throws IOException {
        assertThat(boundPort(Map.of("SERVER_PORT", "9090", "PORT", "10000"))).isEqualTo(9090);
    }
}
