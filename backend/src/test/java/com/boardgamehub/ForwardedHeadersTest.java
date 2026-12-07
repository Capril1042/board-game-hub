package com.boardgamehub;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.function.Consumer;

import jakarta.servlet.http.HttpServletRequest;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.RestClient;

/**
 * Forwarded headers ({@code server.request.header.forwarded.strategy: web-server}) on a real Tomcat:
 * its RemoteIpValve applies X-Forwarded-For, -Proto, -Host and -Port only when the request comes
 * from an internal proxy address.
 *
 * <p>MockMvc bypasses Tomcat, so each nested class starts the application on a random port and sends
 * real HTTP requests from 127.0.0.1. {@link RequestInfoController}, a test-only endpoint, reports what
 * the application sees; it writes nothing. The context still needs the test database, like every
 * {@code @SpringBootTest}.
 */
class ForwardedHeadersTest {

    /** What a request looks like to the application. */
    record RequestInfo(String scheme, boolean secure, String serverName, int serverPort, String remoteAddr) {
    }

    /**
     * Test-only; nested in this test class, so Spring Boot's test type filter keeps it out of every
     * other application context, and {@link Import} registers it here.
     */
    @RestController
    static class RequestInfoController {

        @GetMapping("/test/request-info")
        RequestInfo requestInfo(HttpServletRequest request) {
            return new RequestInfo(request.getScheme(), request.isSecure(), request.getServerName(),
                    request.getServerPort(), request.getRemoteAddr());
        }
    }

    static final String CLIENT_ADDRESS = "203.0.113.7";
    static final String PUBLIC_HOST = "games.example.com";

    /** The headers a TLS-terminating proxy adds for a client at {@link #CLIENT_ADDRESS}. */
    static final Consumer<HttpHeaders> PROXY_HEADERS = (headers) -> {
        headers.set("X-Forwarded-Proto", "https");
        headers.set("X-Forwarded-Host", PUBLIC_HOST);
        headers.set("X-Forwarded-For", CLIENT_ADDRESS);
    };

    static final Consumer<HttpHeaders> NO_HEADERS = (headers) -> {
    };

    /** Requests the endpoint over IPv4 loopback, so the peer address is always 127.0.0.1. */
    static RequestInfo requestInfo(int port, Consumer<HttpHeaders> headers) {
        return RestClient.create("http://127.0.0.1:" + port)
                .get()
                .uri("/test/request-info")
                .headers(headers)
                .retrieve()
                .body(RequestInfo.class);
    }

    // ---------------------------------------------------------------- trusted proxy

    /** The configuration from {@code application.yml}: loopback is one of the default internal proxies. */
    @Nested
    @SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
    @ActiveProfiles("test")
    @Import(RequestInfoController.class)
    class FromTrustedProxy {

        @LocalServerPort
        int port;

        @Test
        @DisplayName("forwarded headers set the scheme, secure flag, host, port and client address")
        void forwardedHeadersApplied() {
            RequestInfo info = requestInfo(port, PROXY_HEADERS);

            assertThat(info.scheme()).isEqualTo("https");
            assertThat(info.secure()).isTrue();
            assertThat(info.serverName()).isEqualTo(PUBLIC_HOST);
            assertThat(info.serverPort()).isEqualTo(443);
            assertThat(info.remoteAddr()).isEqualTo(CLIENT_ADDRESS);
        }

        @Test
        @DisplayName("X-Forwarded-Port sets the port")
        void forwardedPortApplied() {
            RequestInfo info = requestInfo(port, PROXY_HEADERS.andThen((headers) -> headers.set("X-Forwarded-Port", "8443")));

            assertThat(info.serverPort()).isEqualTo(8443);
        }

        @Test
        @DisplayName("without forwarded headers the request keeps its own information")
        void noForwardedHeaders() {
            assertThat(requestInfo(port, NO_HEADERS))
                    .isEqualTo(new RequestInfo("http", false, "127.0.0.1", port, "127.0.0.1"));
        }
    }

    // ---------------------------------------------------------------- untrusted peer

    /**
     * Only 192.0.2.1 (a documentation address the test never uses) is an internal proxy, so the test
     * client at 127.0.0.1 is an untrusted peer. The value contains '/', so Tomcat parses it as CIDR
     * and would fail to start on a malformed value instead of silently trusting nothing.
     */
    @Nested
    @SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
            properties = "server.tomcat.remoteip.internal-proxies=192.0.2.1/32")
    @ActiveProfiles("test")
    @Import(RequestInfoController.class)
    class FromUntrustedPeer {

        @LocalServerPort
        int port;

        @Test
        @DisplayName("forwarded headers from an untrusted peer are ignored")
        void forwardedHeadersIgnored() {
            assertThat(requestInfo(port, PROXY_HEADERS))
                    .isEqualTo(new RequestInfo("http", false, "127.0.0.1", port, "127.0.0.1"));
        }
    }
}
