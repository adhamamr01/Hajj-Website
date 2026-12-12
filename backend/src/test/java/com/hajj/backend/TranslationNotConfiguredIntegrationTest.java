package com.hajj.backend;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** Translation when no key is configured (the default): 503 with a clear message. */
@SpringBootTest
@TestPropertySource(properties = {"app.admin.api-key=test-admin-key", "translation.microsoft.key="})
class TranslationNotConfiguredIntegrationTest {

    @Autowired WebApplicationContext context;

    @Test
    void withoutAKey_translateIs503() throws Exception {
        MockMvcBuilders.webAppContextSetup(context).build()
                .perform(post("/api/admin/translate").header("X-Admin-Key", "test-admin-key")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"from\":\"en\",\"title\":\"t\"}"))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.error").value("Translation is not set up on the server yet."));
    }
}
