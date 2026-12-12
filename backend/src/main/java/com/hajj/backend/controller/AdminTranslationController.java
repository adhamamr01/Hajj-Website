package com.hajj.backend.controller;

import com.hajj.backend.dto.TranslationRequest;
import com.hajj.backend.service.TranslationService;
import com.hajj.backend.translation.TranslationException;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/**
 * Translates an article's text for the editor. Requires the X-Admin-Key header.
 * Nothing is saved: the editor shows the result for review.
 *
 *   POST /api/admin/translate — {"from": "en"|"ar", "title", "summary", "body"}
 *                               → {"title", "summary", "body", "quotations"}
 *
 * 400 invalid or too long, 429 a limit is reached, 502 the service failed, 503 not configured.
 */
@RestController
@RequestMapping("/api/admin/translate")
public class AdminTranslationController {

    private final TranslationService translationService;

    @Value("${app.admin.api-key}")
    private String adminApiKey;

    public AdminTranslationController(TranslationService translationService) {
        this.translationService = translationService;
    }

    @PostMapping
    public ResponseEntity<?> translate(
            @RequestHeader(value = "X-Admin-Key", required = false) String key,
            @Valid @RequestBody TranslationRequest req) {
        if (!adminApiKey.equals(key)) return error(401, "Invalid or missing admin key");
        try {
            return ResponseEntity.ok(translationService.translate(req));
        } catch (TranslationException e) {
            return error(e.getStatus(), e.getMessage());
        }
    }

    private static ResponseEntity<?> error(int status, String message) {
        return ResponseEntity.status(status).body(Map.of("error", message));
    }
}
