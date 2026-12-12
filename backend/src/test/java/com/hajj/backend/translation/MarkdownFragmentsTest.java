package com.hajj.backend.translation;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class MarkdownFragmentsTest {

    /** Splits the text and puts it back with every fragment "translated" to itself. */
    private static String roundTrip(String markdown) {
        MarkdownFragments f = MarkdownFragments.ofMarkdown(markdown);
        return f.rebuild(f.fragments());
    }

    private static List<String> fragments(String markdown) {
        return MarkdownFragments.ofMarkdown(markdown).fragments();
    }

    @Test
    void structureSurvivesUnchanged() {
        String article = """
                # Title

                A paragraph with **bold**, *italic*, ***both*** and [a **link**](https://example.org/a_(b)).

                ## Steps

                - First `code` item
                  - Nested item
                1. Numbered
                2) Also numbered

                ---

                ![A photo](https://example.org/p.webp)

                ```
                not *translated*
                ```

                Line one\\
                Line two, 5 \\* 3 & 1 < 2

                > A quotation

                End.
                """;
        assertThat(roundTrip(article)).isEqualTo(article);
    }

    @Test
    void sendsTextAsHtml_withoutMarkdownOrAddresses() {
        assertThat(fragments("## Read **this** and [the guide](https://example.org/x)\n\n- `code` <b>"))
                .containsExactly(
                        "Read <b>this</b> and <a id=\"0\">the guide</a>",
                        "<span class=\"notranslate\" id=\"0\"></span> &lt;b&gt;");
    }

    @Test
    void joinsTheLinesOfAParagraph_soItIsTranslatedAsOneSentence() {
        assertThat(fragments("One sentence\non two lines.\n\nAnother.")).containsExactly("One sentence on two lines.", "Another.");
    }

    @Test
    void quotationsAreNotSent_andAreCounted() {
        MarkdownFragments f = MarkdownFragments.ofMarkdown(
                "Before\n\n> Quoted line\nstill quoted\n\nIn a verse: ﴿نص الآية﴾ and on.\n\n- > quoted in a list");

        assertThat(f.quotations()).isEqualTo(3);
        assertThat(String.join("|", f.fragments())).doesNotContain("uoted").doesNotContain("نص");
        assertThat(f.rebuild(f.fragments())).contains("> Quoted line\nstill quoted").contains("﴿نص الآية﴾").endsWith("- > quoted in a list");
    }

    @Test
    void translatesImageDescriptions_butNeverAddresses() {
        MarkdownFragments f = MarkdownFragments.ofMarkdown("![The map](https://example.org/map.webp)");
        assertThat(f.fragments()).containsExactly("The map");
        assertThat(f.rebuild(List.of("الخريطة"))).isEqualTo("![الخريطة](https://example.org/map.webp)");
    }

    @Test
    void movedElementsKeepTheirMeaning() {
        MarkdownFragments f = MarkdownFragments.ofMarkdown("Read **this** and [that](https://example.org).");
        assertThat(f.rebuild(List.of("<a id=\"0\">ذلك </a>ثم <b> هذا</b>.")))
                .isEqualTo("[ذلك](https://example.org) ثم **هذا**.");
    }

    @Test
    void separatesWordsFromAttachedMarks() {
        MarkdownFragments f = MarkdownFragments.ofMarkdown("اقرأ هذا و**ذلك**");
        assertThat(f.rebuild(List.of("Read this and<b>that</b>"))).isEqualTo("Read this and **that**");
    }

    @Test
    void damagedResultsLoseNothing_andUnknownElementsAreDropped() {
        MarkdownFragments f = MarkdownFragments.ofMarkdown("See [this](https://example.org) and `code`");
        assertThat(f.rebuild(List.of("<script>x</script> <b>bold <a id=\"9\">?</a>")))
                .isEqualTo("x **bold ?** [https://example.org](https://example.org) `code`");
    }

    @Test
    void emptyTextsNeedNoTranslation() {
        assertThat(MarkdownFragments.ofMarkdown(null).fragments()).isEmpty();
        assertThat(MarkdownFragments.ofPlainText("  ").fragments()).isEmpty();
        assertThat(roundTrip("\n\n---\n")).isEqualTo("\n\n---\n");
    }

    @Test
    void veryLongLinesDoNotBreakIt() {
        for (String unit : List.of("- ", "**", "[", "a ", "> ", "`", "*a", "[a](b", "_ ", "\\")) {
            String text = unit.repeat(50_000 / unit.length());
            assertThat(roundTrip(text)).isNotNull();
        }
    }
}
