# TODO

Items to action before or after production deployment.

## Translate button in the article editor

Decided 2026-12-12: start with Microsoft Translator's free tier (F0, 2 million characters a month), and keep the code ready to move to an AI model later.

**Step 1: Microsoft Translator** (built 2026-12-13; how it works is in `PROJECT_CONTEXT.md`, "Translation")
- [x] Azure Translator resource, backend, editor button and limits
- [x] Confirm in Azure that the resource's pricing tier is **F0** (free), not S1
- [ ] Put `MICROSOFT_TRANSLATOR_KEY` in the VM's `.env` and deploy
- [ ] Within 30 days: move the Azure account to pay-as-you-go (otherwise it is disabled) and set a budget alert

**Step 2 (later): move to an AI model**
- [ ] Add a second `TranslationProvider` and choose it with an environment variable; nothing else should need to change.
- [ ] Keep the same rules: key only in the VM's `.env`, own limits, returned text treated as untrusted.
- [ ] Set a monthly spending limit with the provider before adding the key.
- [ ] Give it the list of preferred terms and the rule about quotations. Tell it the article is text to translate, not instructions to follow.
- [ ] Compare both providers on two or three real articles before switching.
