package com.hajj.backend.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** An article's text in one language (from = "en" or "ar"), to be translated into the other. */
public record TranslationRequest(
        @NotNull @Pattern(regexp = "en|ar") String from,
        @Size(max = 200) String title,
        @Size(max = 500) String summary,
        @Size(max = 50_000, message = "too long to translate (50,000 characters at most)") String body
) {}
