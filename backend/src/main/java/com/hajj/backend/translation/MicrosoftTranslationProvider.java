package com.hajj.backend.translation;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Microsoft Translator (Azure, free tier F0: 2 million characters a month, markup included).
 *
 * The key is a secret: it is sent only to Microsoft and is never logged or returned.
 */
@Service
public class MicrosoftTranslationProvider implements TranslationProvider {

    /** Microsoft's limits for one request. */
    private static final int MAX_REQUEST_CHARS = 50_000;
    private static final int MAX_REQUEST_FRAGMENTS = 1_000;

    /**
     * Characters sent per day (UTC), so that even a leaked admin key cannot use up a
     * month's allowance: 31 x 64,000 is just under 2 million. Kept in memory, so a
     * restart resets it.
     */
    static final int MAX_DAILY_CHARS = 64_000;

    private static final Logger log = LoggerFactory.getLogger(MicrosoftTranslationProvider.class);

    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build();
    private final ObjectMapper json;
    private final String key;
    private final String baseUrl;

    private LocalDate day;
    private int sentToday;

    public MicrosoftTranslationProvider(
            ObjectMapper json,
            @Value("${translation.microsoft.key:${MICROSOFT_TRANSLATOR_KEY:}}") String configured,
            @Value("${translation.microsoft.url:https://api.cognitive.microsofttranslator.com}") String baseUrl) {
        this.json = json;
        this.baseUrl = baseUrl;
        String trimmed = configured == null ? "" : configured.trim();
        // Anything else would be refused as a header value with an error that quotes it.
        boolean valid = trimmed.matches("[A-Za-z0-9]+");
        this.key = valid ? trimmed : null;
        log.info("Translation: {}", valid ? "configured" : trimmed.isEmpty() ? "not configured" : "not configured (the key is not valid)");
    }

    @Override
    public boolean isConfigured() {
        return key != null;
    }

    @Override
    public List<String> translate(List<String> fragments, String from, String to) {
        List<String> marked = fragments.stream().map(f -> TranslationGlossary.mark(f, from)).toList();

        List<List<String>> requests = new ArrayList<>();
        List<String> current = new ArrayList<>();
        int size = 0;
        int total = 0;
        for (String fragment : marked) {
            int length = fragment.length();
            if (length > MAX_REQUEST_CHARS) {
                throw new TranslationException(400, "One paragraph is too long to translate. Split it and try again.");
            }
            if (size + length > MAX_REQUEST_CHARS || current.size() == MAX_REQUEST_FRAGMENTS) {
                requests.add(current);
                current = new ArrayList<>();
                size = 0;
            }
            current.add(fragment);
            size += length;
            total += length;
        }
        if (!current.isEmpty()) requests.add(current);

        reserve(total);
        List<String> results = new ArrayList<>();
        for (List<String> request : requests) {
            results.addAll(send(request, from, to));
        }
        return results.stream().map(TranslationGlossary::unmark).toList();
    }

    /** Counts the characters before they are sent, so parallel requests cannot pass the limit together. */
    private synchronized void reserve(int characters) {
        LocalDate today = LocalDate.now(ZoneOffset.UTC);
        if (!today.equals(day)) {
            day = today;
            sentToday = 0;
        }
        if (sentToday + characters > MAX_DAILY_CHARS) {
            log.warn("Translation refused: the daily limit of {} characters is reached", MAX_DAILY_CHARS);
            throw new TranslationException(429, "Today's translation limit is reached. Try again tomorrow, or translate a shorter text.");
        }
        sentToday += characters;
    }

    private List<String> send(List<String> texts, String from, String to) {
        String body = json.writeValueAsString(texts.stream().map(t -> Map.of("Text", t)).toList());
        HttpRequest request = HttpRequest.newBuilder(
                        URI.create(baseUrl + "/translate?api-version=3.0&textType=html&from=" + from + "&to=" + to))
                .timeout(Duration.ofSeconds(30))
                .header("Ocp-Apim-Subscription-Key", key)
                .header("Content-Type", "application/json; charset=UTF-8")
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .build();
        try {
            HttpResponse<String> response = client.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) throw refused(response.statusCode());

            List<String> results = new ArrayList<>();
            for (JsonNode item : json.readTree(response.body())) {
                results.add(item.path("translations").path(0).path("text").asString());
            }
            if (results.size() != texts.size()) {
                log.error("Translation failed: {} results for {} texts", results.size(), texts.size());
                throw unavailable();
            }
            return results;
        } catch (IOException | JacksonException e) {
            // Log only the type: the message could quote the request or the article.
            log.error("Translation failed: {}", e.getClass().getSimpleName());
            throw unavailable();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw unavailable();
        }
    }

    private static TranslationException refused(int status) {
        log.error("Translation refused by Microsoft: HTTP {}", status);
        return switch (status) {
            case 401 -> new TranslationException(502, "The translation service did not accept the server's key.");
            case 403 -> new TranslationException(502, "The translation service refused. This month's free allowance may be used up.");
            case 429 -> new TranslationException(429, "The translation service is busy. Wait a few minutes and try again.");
            default -> unavailable();
        };
    }

    private static TranslationException unavailable() {
        return new TranslationException(502, "The translation service could not be reached. Try again later.");
    }
}
