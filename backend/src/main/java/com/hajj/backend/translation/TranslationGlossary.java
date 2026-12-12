package com.hajj.backend.translation;

import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * The site's own wording for names that Microsoft gets wrong (it turns "Meeqat" into
 * "الميكة"), written as Microsoft's markup: its dynamic dictionary for terms, which lets
 * the sentence adapt around them, and "notranslate" for place names going into Arabic.
 *
 * Going into Arabic, Microsoft drops an "and" or a comma that stands between two such
 * names, so those are made part of the fixed wording.
 */
final class TranslationGlossary {

    private static final Map<String, String> TERMS_TO_ARABIC = Map.of(
            "Ihram", "الإحرام",
            "Meeqat", "الميقات",
            "Miqat", "الميقات",
            "Meeqats", "المواقيت",
            "Miqats", "المواقيت",
            "five Meeqats", "المواقيت الخمسة",
            "Tawaf", "الطواف",
            "Sa'i", "السعي");

    private static final Map<String, String> PLACES_TO_ARABIC = Map.of(
            "Dhul-Hulayfah", "ذو الحليفة",
            "Al-Juhfah", "الجحفة",
            "al-Juhfah", "الجحفة",
            "Juhfah", "الجحفة",
            "Qarn al-Manazil", "قرن المنازل",
            "Yalamlam", "يلملم",
            "Dhat 'Irq", "ذات عرق",
            "Arafat", "عرفات",
            "Muzdalifah", "مزدلفة",
            "Mina", "منى");

    private static final Map<String, String> TO_ENGLISH = Map.ofEntries(
            Map.entry("الإحرام", "Ihram"),
            Map.entry("الميقات", "Meeqat"),
            Map.entry("المواقيت", "Meeqats"),
            Map.entry("الطواف", "Tawaf"),
            Map.entry("السعي", "Sa'i"),
            Map.entry("ذو الحليفة", "Dhul-Hulayfah"),
            Map.entry("ذي الحليفة", "Dhul-Hulayfah"),
            Map.entry("ذا الحليفة", "Dhul-Hulayfah"),
            Map.entry("الجحفة", "Al-Juhfah"),
            Map.entry("قرن المنازل", "Qarn al-Manazil"),
            Map.entry("يلملم", "Yalamlam"),
            Map.entry("ذات عرق", "Dhat 'Irq"),
            Map.entry("عرفات", "Arafat"),
            Map.entry("مزدلفة", "Muzdalifah"),
            Map.entry("منى", "Mina"));

    private static final Map<String, String> TO_ARABIC = new LinkedHashMap<>(TERMS_TO_ARABIC);
    static {
        TO_ARABIC.putAll(PLACES_TO_ARABIC);
    }

    private static final String WORD_START = "(?<![\\p{L}\\p{N}])";
    private static final Pattern ENGLISH_NAMES =
            names("(?:(?<comma>, )|" + WORD_START + ")(?<and>and )?(?<the>the )?(?<tags>(?:<[bi]>){0,3})", TO_ARABIC);
    /** The Arabic "and" is written onto the next word, so it may come before a name. */
    private static final Pattern ARABIC_NAMES = names(WORD_START + "(?<and>و)?", TO_ENGLISH);

    private static final Pattern NAME_SPAN = Pattern.compile("<span class=\"notranslate\">([^<]*)</span>");

    private TranslationGlossary() {}

    private static Pattern names(String before, Map<String, String> glossary) {
        String alternatives = glossary.keySet().stream()
                .sorted(Comparator.comparingInt(String::length).reversed())
                .map(name -> Pattern.quote(name).replace("'", "\\E['’‘]\\Q"))
                .collect(Collectors.joining("|"));
        return Pattern.compile(before + "(?<name>" + alternatives + ")(?![\\p{L}\\p{N}])");
    }

    static String mark(String fragment, String from) {
        return from.equals("en") ? markEnglish(fragment) : markArabic(fragment);
    }

    private static String markEnglish(String fragment) {
        StringBuilder out = new StringBuilder();
        Matcher m = ENGLISH_NAMES.matcher(fragment);
        int last = 0;
        while (m.find()) {
            String name = m.group("name");
            String plain = name.replaceAll("[’‘]", "'");
            String tags = m.group("tags");
            String comma = orEmpty(m.group("comma"));
            String and = orEmpty(m.group("and"));
            String the = orEmpty(m.group("the"));
            boolean inList = !comma.isEmpty() && m.start() == last && last > 0 && tags.isEmpty();

            out.append(fragment, last, m.start());
            if (!inList) out.append(comma);
            // Without an "and", "the" stays in the sentence for Microsoft to deal with.
            if (and.isEmpty()) out.append(the);
            out.append(tags);

            String arabic = (inList ? "، " : "") + (and.isEmpty() ? "" : "و") + TO_ARABIC.get(plain);
            if (PLACES_TO_ARABIC.containsKey(plain)) {
                out.append("<span class=\"notranslate\">").append(arabic).append("</span>");
            } else {
                String source = (inList ? comma : "") + (and.isEmpty() ? "" : and + the) + name;
                out.append(dictionary(source, arabic));
            }
            last = m.end();
        }
        return out.append(fragment.substring(last)).toString();
    }

    private static String markArabic(String fragment) {
        return ARABIC_NAMES.matcher(fragment).replaceAll(r -> Matcher.quoteReplacement(
                orEmpty(r.group("and")) + dictionary(r.group("name"), TO_ENGLISH.get(r.group("name")))));
    }

    private static String dictionary(String source, String translation) {
        return "<mstrans:dictionary translation=\"" + translation + "\">" + source + "</mstrans:dictionary>";
    }

    private static String orEmpty(String s) {
        return s == null ? "" : s;
    }

    /** Takes the place-name spans out again; the dictionary markup is already gone from the result. */
    static String unmark(String translated) {
        return NAME_SPAN.matcher(translated).replaceAll(r -> Matcher.quoteReplacement(r.group(1))).replace(" ،", "،");
    }
}
