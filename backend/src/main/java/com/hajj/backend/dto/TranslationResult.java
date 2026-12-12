package com.hajj.backend.dto;

/**
 * The translated text. Quotations are left in the original language, because Quran and
 * hadith need their established wording; quotations is how many there are.
 */
public record TranslationResult(String title, String summary, String body, int quotations) {}
