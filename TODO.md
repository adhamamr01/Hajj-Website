# TODO

Items to action before or after production deployment.

## Translate button in the article editor

Decided 2026-12-12: start with Microsoft Translator's free tier (F0, 2 million characters a month), and keep the code ready to move to an AI model later.

**Step 1: Microsoft Translator**
- [ ] Owner: create an Azure account and a Translator resource on the **Free F0** tier (not S1, which is billed). Put the key in the secrets file, never in chat or the repo.
- [ ] Approve a mockup of the button before building.
- [ ] Backend: `POST /api/admin/translate` (needs `X-Admin-Key`) takes the source language with title, summary and body, and returns them in the other language. It saves nothing.
- [ ] Put the provider behind one small Java interface (`TranslationProvider`), so the editor and the endpoint don't know which service is used.
- [ ] Convert the Markdown to HTML for translation and back, because Microsoft only skips text in HTML mode. Headings, lists, links and images must come back intact.
- [ ] Don't translate quotations (`>` blocks): return them as they are and flag them, so Quran and hadith are filled in by hand from an established source.
- [ ] Fixed wording for names (Ihram, the five Meeqats, Tawaf, Arafat) with the dynamic dictionary. Microsoft advises it only for proper names and product names.
- [ ] Split long articles: 50,000 characters per request at most.
- [ ] Editor: "Translate to Arabic" / "Translate to English". Ask before replacing existing text, allow undo, and show "Translated, not reviewed yet" until the text is edited or marked as reviewed. Never save or publish by itself.

**Security (both steps)**
- [ ] The provider's key lives only in the VM's `.env`. It never reaches the browser, the logs or an error message.
- [ ] Its own limits: a low rate limit and a maximum article length, so a leaked admin key can't use up the allowance or run up a bill.
- [ ] Treat the returned text as untrusted: plain Markdown only, shown through the existing safe renderer.

**Step 2 (later): move to an AI model**
- [ ] Add a second `TranslationProvider` and choose it with an environment variable; nothing else should need to change.
- [ ] Set a monthly spending limit with the provider before adding the key.
- [ ] Give it the list of preferred terms and the rule about quotations. Tell it the article is text to translate, not instructions to follow.
- [ ] Compare both providers on two or three real articles before switching.
