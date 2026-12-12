package com.hajj.backend.translation;

import org.springframework.web.util.HtmlUtils;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Splits a text into HTML fragments to translate, and puts the translations back.
 *
 * The Markdown structure never leaves the server: heading marks, list marks, addresses,
 * images, code and quotations are kept here, and each paragraph, heading or list item is
 * sent as one fragment in which bold, italic and links are b, i and a elements and
 * anything to leave alone is an empty "notranslate" span.
 */
public final class MarkdownFragments {

    private static final Pattern FENCE = Pattern.compile("\\s{0,3}(```+|~~~+).*");
    private static final Pattern QUOTE = Pattern.compile("\\s*(?:(?:[-*+]|\\d{1,9}[.)])\\s+){0,5}>.*");
    /** Rules, underlines of headings, and link definitions: nothing to translate. */
    private static final Pattern FIXED_LINE = Pattern.compile("\\s*(?:[-*_=](?:\\s*[-*_=])*+|\\[[^\\]]+\\]:.*)\\s*");
    private static final Pattern HEADING = Pattern.compile("(\\s{0,3}#{1,6}\\s+)(.*)");
    private static final Pattern LIST_ITEM = Pattern.compile("(\\s*(?:[-*+]|\\d{1,9}[.)])\\s+(?:#{1,6}\\s+)?)(.*)");
    private static final Pattern INDENT = Pattern.compile("(\\s*)(.*)");
    private static final Pattern HARD_BREAK = Pattern.compile("(.*?)( {2,}|\\\\)");

    private static final Pattern INLINE = Pattern.compile(
            "(?<verse>﴿[^﴾]*﴾)"
            + "|(?<escape>\\\\[!-/:-@\\[-`{-~])"
            + "|(?<code>(`++).+?\\4)"
            + "|!\\[(?<alt>[^\\]]*)\\]\\((?<image>[^)]*)\\)"
            + "|\\[(?<text>[^\\[\\]]*+(?:\\[[^\\[\\]]*+\\][^\\[\\]]*+){0,20})\\]\\((?<link>[^()]*+(?:\\([^()]*+\\)[^()]*+){0,20})\\)"
            + "|(?<address><(?:https?|mailto):[^>\\s]+>|https?://[^\\s<>()،؛]*[^\\s<>()،؛.,;:!?*_])"
            + "|\\*\\*(?=\\S)(?<bold>.+?)(?<=\\S)\\*\\*(?!\\*)"
            + "|(?<![\\p{L}\\p{N}])__(?=\\S)(?<bold2>.+?)(?<=\\S)__(?![\\p{L}\\p{N}])"
            + "|\\*(?=\\S)(?<italic>[^*]+)(?<=\\S)\\*"
            + "|(?<![\\p{L}\\p{N}])_(?=\\S)(?<italic2>[^_]+)(?<=\\S)_(?![\\p{L}\\p{N}])");

    private static final Pattern TAG = Pattern.compile("<(/?)(\\w+)[^>]*>");
    private static final Pattern ID = Pattern.compile(" id=\"(\\d{1,6})\"");
    private static final Pattern HAS_WORDS = Pattern.compile("\\p{L}");

    /** One piece of the result, in order: text kept as it is, or a fragment to translate. */
    private sealed interface Piece {}
    private record Kept(String text) implements Piece {}
    /** index -1 = nothing but images: html is used as it is. */
    private record Translated(int index, String html, List<Item> items) implements Piece {}

    /** What an id in a fragment stands for: the address of a link, or something to put back whole. */
    private record Item(boolean link, String value, Translated alt) {}

    private final List<Piece> pieces = new ArrayList<>();
    private final List<String> fragments = new ArrayList<>();
    private int quotations;

    private MarkdownFragments() {}

    public static MarkdownFragments ofPlainText(String text) {
        MarkdownFragments result = new MarkdownFragments();
        if (text != null && !text.isBlank()) result.pieces.add(result.translate(escape(text.strip()), List.of()));
        return result;
    }

    public static MarkdownFragments ofMarkdown(String markdown) {
        MarkdownFragments result = new MarkdownFragments();
        if (markdown != null) result.parse(markdown.replace("\r\n", "\n").split("\n", -1));
        return result;
    }

    public List<String> fragments() {
        return fragments;
    }

    /** How many quotations were left untranslated. */
    public int quotations() {
        return quotations;
    }

    // ── Splitting ─────────────────────────────────────────────────────────

    private void parse(String[] lines) {
        int i = 0;
        while (i < lines.length) {
            String line = lines[i];
            Matcher fence = FENCE.matcher(line);
            if (fence.matches()) {
                String mark = fence.group(1);
                keep(line, i++ > 0);
                boolean open = true;
                while (open && i < lines.length) {
                    open = !lines[i].strip().startsWith(mark);
                    keep(lines[i++], true);
                }
            } else if (QUOTE.matcher(line).matches()) {
                // A quotation runs until a blank line: Markdown lets its later lines leave out the ">".
                quotations++;
                while (i < lines.length && !lines[i].isBlank()) keep(lines[i], i++ > 0);
            } else if (line.isBlank() || FIXED_LINE.matcher(line).matches()) {
                keep(line, i++ > 0);
            } else {
                i = parseText(lines, i);
            }
        }
    }

    /** A heading is one line; a paragraph or list item also takes the plain lines that follow it. */
    private int parseText(String[] lines, int i) {
        Matcher start = HEADING.matcher(lines[i]);
        boolean heading = start.matches();
        if (!heading) {
            start = LIST_ITEM.matcher(lines[i]);
            if (!start.matches()) {
                start = INDENT.matcher(lines[i]);
                start.matches();
            }
        }
        pieces.add(new Kept((i > 0 ? "\n" : "") + start.group(1)));
        StringBuilder text = new StringBuilder(start.group(2));
        i++;
        if (!heading) {
            while (i < lines.length && !HARD_BREAK.matcher(lines[i - 1]).matches() && isPlain(lines[i])) {
                text.append(' ').append(lines[i++].strip());
            }
        }
        String content = text.toString();
        Matcher hardBreak = HARD_BREAK.matcher(content);
        boolean breaks = hardBreak.matches();
        addInline(breaks ? hardBreak.group(1) : content.stripTrailing());
        if (breaks) pieces.add(new Kept(hardBreak.group(2)));
        return i;
    }

    private static boolean isPlain(String line) {
        return !line.isBlank() && !FENCE.matcher(line).matches() && !QUOTE.matcher(line).matches()
                && !FIXED_LINE.matcher(line).matches() && !HEADING.matcher(line).matches()
                && !LIST_ITEM.matcher(line).matches();
    }

    private void keep(String line, boolean newLine) {
        pieces.add(new Kept((newLine ? "\n" : "") + line));
    }

    private void addInline(String text) {
        List<Item> items = new ArrayList<>();
        String html = toHtml(text, items);
        if (HAS_WORDS.matcher(TAG.matcher(html).replaceAll("")).find()) {
            pieces.add(translate(html, items));
        } else if (items.stream().anyMatch(item -> item.alt() != null)) {
            // Only images: no sentence to translate, but their descriptions are.
            pieces.add(new Translated(-1, html, items));
        } else {
            pieces.add(new Kept(text));
        }
    }

    private Translated translate(String html, List<Item> items) {
        fragments.add(html);
        return new Translated(fragments.size() - 1, html, items);
    }

    private String toHtml(String text, List<Item> items) {
        StringBuilder html = new StringBuilder();
        Matcher m = INLINE.matcher(text);
        int last = 0;
        while (m.find()) {
            html.append(escape(text.substring(last, m.start())));
            last = m.end();
            String bold = m.group("bold") != null ? m.group("bold") : m.group("bold2");
            String italic = m.group("italic") != null ? m.group("italic") : m.group("italic2");
            if (bold != null) {
                html.append("<b>").append(toHtml(bold, items)).append("</b>");
            } else if (italic != null) {
                html.append("<i>").append(toHtml(italic, items)).append("</i>");
            } else if (m.group("text") != null) {
                int id = items.size();
                items.add(new Item(true, m.group("link"), null));
                html.append("<a id=\"").append(id).append("\">").append(toHtml(m.group("text"), items)).append("</a>");
            } else {
                if (m.group("verse") != null) quotations++;
                html.append("<span class=\"notranslate\" id=\"").append(items.size()).append("\"></span>");
                String alt = m.group("alt");
                items.add(alt != null && HAS_WORDS.matcher(alt).find()
                        ? new Item(false, m.group("image"), translate(escape(alt), List.of()))
                        : new Item(false, m.group(), null));
            }
        }
        return html.append(escape(text.substring(last))).toString();
    }

    private static String escape(String text) {
        return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
    }

    // ── Putting the translations back ─────────────────────────────────────

    public String rebuild(List<String> translations) {
        StringBuilder out = new StringBuilder();
        for (Piece piece : pieces) {
            switch (piece) {
                case Kept kept -> out.append(kept.text());
                case Translated t -> out.append(
                        toMarkdown(t.index() < 0 ? t.html() : translations.get(t.index()), t.items(), translations));
            }
        }
        return out.toString();
    }

    /**
     * Turns one translated fragment back into Markdown. The fragment comes from outside, so
     * unknown elements are dropped, unclosed ones are closed, and a link or image that went
     * missing is added at the end instead of being lost.
     */
    private static String toMarkdown(String html, List<Item> items, List<String> translations) {
        // Markdown ignores marks with a space just inside them: move such spaces outside.
        String tidy = html.replaceAll("\\s+", " ")
                .replaceAll("((?:<(?:b|i|a id=\"\\d+\")>)+) ", " $1")
                .replaceAll(" ((?:</(?:b|i|a)>)+)", "$1 ")
                .replaceAll("<(b|i)></\\1>", "")
                // "و" is attached to the next word, so English can come back as "and<b>this</b>".
                .replaceAll("(?<=[a-z])(?=<(?:b|i|a id=\"\\d+\")>)", " ")
                .replaceAll(" {2,}", " ")
                .strip();

        StringBuilder out = new StringBuilder();
        Deque<String> open = new ArrayDeque<>();
        Set<Integer> used = new HashSet<>();
        Matcher m = TAG.matcher(tidy);
        int last = 0;
        while (m.find()) {
            out.append(HtmlUtils.htmlUnescape(tidy.substring(last, m.start())));
            last = m.end();
            String name = m.group(2);
            boolean closing = !m.group(1).isEmpty();
            Matcher idMatcher = ID.matcher(m.group());
            int id = idMatcher.find() ? Integer.parseInt(idMatcher.group(1)) : -1;
            boolean known = id >= 0 && id < items.size();
            if (closing) {
                if (!open.isEmpty() && name.equals(elementOf(open.peek()))) out.append(open.pop());
            } else if (name.equals("b") || name.equals("i")) {
                String mark = name.equals("b") ? "**" : "*";
                open.push(mark);
                out.append(mark);
            } else if (name.equals("a") && known && items.get(id).link()) {
                used.add(id);
                open.push("](" + items.get(id).value() + ")");
                out.append('[');
            } else if (known && !items.get(id).link() && used.add(id)) {
                out.append(whole(items.get(id), translations));
            }
        }
        out.append(HtmlUtils.htmlUnescape(tidy.substring(last)));
        while (!open.isEmpty()) out.append(open.pop());
        for (int id = 0; id < items.size(); id++) {
            if (used.contains(id)) continue;
            Item item = items.get(id);
            out.append(' ').append(item.link() ? "[" + item.value() + "](" + item.value() + ")" : whole(item, translations));
        }
        return out.toString();
    }

    private static String elementOf(String mark) {
        return switch (mark) {
            case "**" -> "b";
            case "*" -> "i";
            default -> "a";
        };
    }

    private static String whole(Item item, List<String> translations) {
        if (item.alt() == null) return item.value();
        String alt = toMarkdown(translations.get(item.alt().index()), List.of(), translations).replaceAll("[\\[\\]]", "");
        return "![" + alt + "](" + item.value() + ")";
    }
}
