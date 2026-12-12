package com.hajj.backend;

import com.hajj.backend.filter.RateLimitFilter;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/**
 * Translation with a local HttpServer standing in for Microsoft. It returns every text
 * as it came, minus the dictionary markup, the way the real service does.
 * The context is rebuilt for each test because the daily limit is kept in memory.
 */
@SpringBootTest
@DirtiesContext(classMode = DirtiesContext.ClassMode.BEFORE_EACH_TEST_METHOD)
@TestPropertySource(properties = {"app.admin.api-key=test-admin-key", "translation.microsoft.key=FakeTranslatorKey1"})
class TranslationIntegrationTest {

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final AtomicInteger NEXT_IP = new AtomicInteger();
    private static final List<Received> received = new CopyOnWriteArrayList<>();
    private static volatile int fakeStatus = 200;
    private static final HttpServer fakeMicrosoft = start();

    record Received(String query, String key, List<String> texts) {}

    private static HttpServer start() {
        try {
            HttpServer server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
            server.createContext("/translate", exchange -> {
                List<String> texts = new ArrayList<>();
                for (JsonNode n : JSON.readTree(exchange.getRequestBody().readAllBytes())) texts.add(n.path("Text").asString());
                received.add(new Received(exchange.getRequestURI().getQuery(),
                        exchange.getRequestHeaders().getFirst("Ocp-Apim-Subscription-Key"), texts));
                byte[] body = JSON.writeValueAsString(texts.stream().map(t -> Map.of("translations", List.of(Map.of(
                        "text", t.replaceAll("<mstrans:dictionary translation=\"([^\"]*)\">[^<]*</mstrans:dictionary>", "$1"))))).toList())
                        .getBytes(StandardCharsets.UTF_8);
                exchange.sendResponseHeaders(fakeStatus, body.length);
                exchange.getResponseBody().write(body);
                exchange.close();
            });
            server.start();
            return server;
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    @DynamicPropertySource
    static void url(DynamicPropertyRegistry registry) {
        registry.add("translation.microsoft.url", () -> "http://127.0.0.1:" + fakeMicrosoft.getAddress().getPort());
    }

    @AfterAll
    static void stop() {
        fakeMicrosoft.stop(0);
    }

    @Autowired WebApplicationContext context;
    @Autowired RateLimitFilter rateLimitFilter;
    MockMvc mvc;

    @BeforeEach
    void setup() {
        received.clear();
        fakeStatus = 200;
        mvc = MockMvcBuilders.webAppContextSetup(context)
                .apply(SecurityMockMvcConfigurers.springSecurity())
                .addFilters(rateLimitFilter)
                .build();
    }

    private ResultActions send(String key, String ip, String from, String title, String summary, String body) throws Exception {
        Map<String, String> request = new HashMap<>();
        request.put("from", from);
        request.put("title", title);
        request.put("summary", summary);
        request.put("body", body);
        return mvc.perform(post("/api/admin/translate").header("X-Admin-Key", key).header("X-Forwarded-For", ip)
                .contentType(MediaType.APPLICATION_JSON).content(JSON.writeValueAsString(request)));
    }

    private ResultActions send(String from, String title, String summary, String body) throws Exception {
        return send("test-admin-key", "10.96.0." + NEXT_IP.incrementAndGet(), from, title, summary, body);
    }

    @Test
    void translatesEveryField_withFixedNames_andKeepsQuotations() throws Exception {
        send("en", "Ihram", "", "## Tawaf\n\nGo to Mina and Arafat.\n\n> Quoted Ihram")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.title").value("الإحرام"))
                .andExpect(jsonPath("$.summary").value(""))
                .andExpect(jsonPath("$.body").value("## الطواف\n\nGo to منى وعرفات.\n\n> Quoted Ihram"))
                .andExpect(jsonPath("$.quotations").value(1));

        assertThat(received).hasSize(1);
        assertThat(received.get(0).key()).isEqualTo("FakeTranslatorKey1");
        assertThat(received.get(0).query()).contains("from=en").contains("to=ar").contains("textType=html");
        assertThat(String.join("|", received.get(0).texts())).doesNotContain("Quoted");
    }

    @Test
    void andsAndCommasBetweenNames_arePartOfTheFixedWording() throws Exception {
        send("en", "Ihram and the five Meeqats", "In short, Mina, Muzdalifah and Arafat", "**Ihram** and **Tawaf**, then the Sa’i")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.title").value("الإحرام والمواقيت الخمسة"))
                .andExpect(jsonPath("$.summary").value("In short, منى، مزدلفة وعرفات"))
                .andExpect(jsonPath("$.body").value("**الإحرام** **والطواف**, then the السعي"));
    }

    @Test
    void arabicNames_areFoundBehindAnAttachedAnd_butNotInsideOtherWords() throws Exception {
        send("ar", "الميقات والجحفة", null, "تمنى يلملم")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.title").value("Meeqat وAl-Juhfah"))
                .andExpect(jsonPath("$.body").value("تمنى Yalamlam"));
    }

    @Test
    void nothingToTranslate_makesNoRequest() throws Exception {
        send("en", "", null, "\n").andExpect(status().isOk());
        assertThat(received).isEmpty();
    }

    @Test
    void longArticles_areSplitIntoSeveralRequests() throws Exception {
        // 48,000 characters, which the fixed wording of the names takes over 50,000.
        send("en", null, null, ("Ihram Ihram " + "word ".repeat(190) + "\n\n").repeat(50)).andExpect(status().isOk());

        assertThat(received).hasSize(2);
        assertThat(received).allSatisfy(r ->
                assertThat(r.texts().stream().mapToInt(String::length).sum()).isLessThanOrEqualTo(50_000));
    }

    @Test
    void dailyLimit_countsTheMarkupToo() throws Exception {
        // 6,000 characters of names become far more once the fixed wording is added.
        String names = ("Ihram ".repeat(100) + "\n\n").repeat(10);
        send("en", null, null, names).andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.error").value(org.hamcrest.Matchers.containsString("Today's translation limit")));
        assertThat(received).isEmpty();
    }

    @Test
    void wrongKey_is401_andTooLongOrUnknownLanguage_is400() throws Exception {
        send("wrong", "10.96.1.1", "en", "t", null, null).andExpect(status().isUnauthorized());
        send("en", null, null, "a".repeat(50_001)).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("body: too long to translate (50,000 characters at most)"));
        send("fr", "t", null, null).andExpect(status().isBadRequest());
        assertThat(received).isEmpty();
    }

    @Test
    void sixthRequestInAMinute_is429() throws Exception {
        for (int i = 0; i < 5; i++) send("test-admin-key", "10.96.1.2", "en", "t", null, null).andExpect(status().isOk());
        send("test-admin-key", "10.96.1.2", "en", "t", null, null).andExpect(status().isTooManyRequests());
    }

    @Test
    void failuresOfTheService_giveAClearMessage_withoutTheKey() throws Exception {
        for (int[] c : new int[][] {{401, 502}, {403, 502}, {429, 429}, {500, 502}}) {
            fakeStatus = c[0];
            String body = send("en", "t", null, null).andExpect(status().is(c[1])).andReturn().getResponse().getContentAsString();
            assertThat(body).contains("translation service").doesNotContain("FakeTranslatorKey1");
        }
    }
}
