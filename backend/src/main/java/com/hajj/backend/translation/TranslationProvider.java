package com.hajj.backend.translation;

import java.util.List;

/**
 * A service that translates text. This is the only thing the rest of the app knows
 * about the service in use, so replacing it (e.g. with an AI model) means adding
 * another implementation.
 */
public interface TranslationProvider {

    /** Whether the service has the settings (such as its key) it needs. */
    boolean isConfigured();

    /**
     * Translates HTML fragments between "en" and "ar": one result per fragment, in the
     * same order. Fragments use only b, i, a and span elements. Every element must come
     * back with its id, and an element with class "notranslate" must come back as it is.
     *
     * @throws TranslationException when the service refuses or cannot be reached
     */
    List<String> translate(List<String> fragments, String from, String to);
}
