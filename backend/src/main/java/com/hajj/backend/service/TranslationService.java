package com.hajj.backend.service;

import com.hajj.backend.dto.TranslationRequest;
import com.hajj.backend.dto.TranslationResult;
import com.hajj.backend.translation.MarkdownFragments;
import com.hajj.backend.translation.TranslationException;
import com.hajj.backend.translation.TranslationProvider;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;

/** Translates an article's title, summary and Markdown body, keeping the Markdown intact. */
@Service
public class TranslationService {

    private final TranslationProvider provider;

    public TranslationService(TranslationProvider provider) {
        this.provider = provider;
    }

    public TranslationResult translate(TranslationRequest req) {
        if (!provider.isConfigured()) {
            throw new TranslationException(503, "Translation is not set up on the server yet.");
        }
        String to = req.from().equals("en") ? "ar" : "en";
        List<MarkdownFragments> parts = List.of(
                MarkdownFragments.ofPlainText(req.title()),
                MarkdownFragments.ofPlainText(req.summary()),
                MarkdownFragments.ofMarkdown(req.body()));

        List<String> fragments = new ArrayList<>();
        parts.forEach(p -> fragments.addAll(p.fragments()));
        List<String> translated = fragments.isEmpty() ? List.of() : provider.translate(fragments, req.from(), to);

        List<String> results = new ArrayList<>();
        int start = 0;
        for (MarkdownFragments part : parts) {
            int end = start + part.fragments().size();
            results.add(part.rebuild(translated.subList(start, end)));
            start = end;
        }
        return new TranslationResult(results.get(0), results.get(1), results.get(2), parts.get(2).quotations());
    }
}
