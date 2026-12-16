# 47 Guest help (#334, D183)

`/help` and `/help/<question>`: answers for guests, written in the manual. Design: "Help · B" on the v2 guest concepts canvas. User-facing note: `manual/08-guest-site.md#guest-help`.

## Writing an answer

A guest page in `docs/manual/` has `audience: [guest]` and a `blurb:` (the topic card's line). Each `## Question?` is a page; its first paragraph is the answer, in a sentence or two; then detail. Say only what the site or its terms say (D96). For a fact that lives in code, use a placeholder: `{{launch-terms}}` (add new ones to `HELP_FACTS`). Links: our own pages (`/near/accra`) or `https://`; anything else becomes plain words. A writers' note goes in an HTML comment. Question addresses come from the heading, so changing a question changes its address: keep published questions' words, or say so in the pull request.

## Files

| File | What it does |
| --- | --- |
| `layers/manual/server/lib/guestHelp.ts` | `fillHelpFacts()`, `helpTopic()`, `guestHelp()` (pages for guests only), `findQuestion()`, `searchHelp()` (every word, question and answer). Pure; tests in `tests/unit/manual/guest-help.test.ts` |
| `layers/manual/server/utils/guestHelpStore.ts` | `loadGuestHelp()` from the server assets (once per start), `guestHelpLinks()` for the sitemap and llms.txt |
| `layers/manual/server/api/help/index.get.ts`, `[question].get.ts` | Public by design: guest pages only; 404 for anything else |
| `layers/manual/app/pages/help/index.vue`, `[question].vue` | The guest pages (layout `guest`; no Nuxt UI, no i18n) |
| `layers/manual/server/lib/manualDoc.ts` | `guest` audience; `STAFF_AUDIENCES` is what `for: everyone` means |
| `layers/catalogue/shared/utils/geo.ts` | `helpUrl()`; help in the sitemap, llms.txt and llms-full.txt |

## Checks

- Unit: `tests/unit/manual/guest-help.test.ts` (topics, guest pages only, answer-first lengths, filled facts, deposits match the presets, links, search, `everyone`); `tests/unit/guest/guest-weight.test.ts` covers the help pages.
- Smoke: "guest help" (pages, search, FAQPage, canonical, 404s, no staff page through the API, sitemap, llms.txt); `scripts/llms-check.mjs` checks each help answer in llms-full.txt is its page's FAQPage answer; axe on `/help`, `/help?q=refund` and one answer; Lighthouse on `/help` and one answer (a search is noindex).
