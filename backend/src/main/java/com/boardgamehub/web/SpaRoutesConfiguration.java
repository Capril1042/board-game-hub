package com.boardgamehub.web;

import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.ViewControllerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * Serves the frontend's {@code index.html} for frontend routes that a browser may load directly
 * (an invite link, or a refresh), so the frontend router can render them.
 *
 * <p>Only the routes listed here are forwarded; there is deliberately no catch-all. {@code /api/**},
 * static assets and every other path keep their normal handling, including the problem+json 404 for
 * anything that does not exist. {@code /} needs no entry: Spring Boot's welcome page already serves
 * {@code index.html} there. Add a line here when the frontend gains a new deep-linkable route.
 *
 * <p>A view controller answers {@code GET} and {@code HEAD} only. The share code is not validated
 * here: the frontend validates and normalizes it and shows its own message for an invalid one.
 */
@Configuration(proxyBeanMethods = false)
class SpaRoutesConfiguration implements WebMvcConfigurer {

    static final String INDEX_FORWARD = "forward:/index.html";

    @Override
    public void addViewControllers(ViewControllerRegistry registry) {
        registry.addViewController("/g/{shareCode}").setViewName(INDEX_FORWARD);
    }
}
