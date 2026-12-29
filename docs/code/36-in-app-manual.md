# 36 In-app manual, Ask Help and What's new (#332, #333, #666)

Decisions D91 (how it's served), D92 (who reads what) and D93 (What's new). User-facing page: `manual/16-help.md`.

## One source

`docs/manual/*.md` is the only place the manual is written (CLAUDE.md rule 10). Each page starts with frontmatter:

```markdown
---
title: Reporting a test, and a failure with evidence
order: 14
audience: [tester]
---
```

- **title:** shown in the app; quote it when it contains a colon. **order:** position in the list (the file's number by default).
- **audience:** any of `tester`, `host`, `partner`, `sys-admin`, or `guest` for guest help at /help (#334, D183, `48-guest-help.md`); `<!-- for: everyone -->` means the first four. Sys-admins read every page. **A page with no audience is for sys-admins only**, so a new page never reaches testers by mistake. `tests/unit/manual/manual.test.ts` fails a page without a title, order or known audience, and fails if the staff pages (payments console, platform switches, security, audit log, themes, guest site, guest app, payment terms, Test Lab admin) are open to anyone but sys-admins.
- **A section for some readers only:** put `<!-- for: sys-admin -->` (or any audiences) at the end of a `##` or `###` heading line. That section, to the next heading at its level or above, is shown only to those readers and sys-admins, and its headings stay out of their search and "On this page". Use it for staff steps inside a page hosts or partners read, such as "Adding a host or partner (82Brands)". GitHub hides the comment, and the anchor ignores it.
- **A section for scouts:** `<!-- for: scout -->` puts a section on scouts' phones as their Help, wherever it is in the manual (#1196, `74-scouts.md`), and nothing else of the page. No reader of the manual itself is a scout, so a page's `audience` never names one.
- Raw HTML in a page is shown as text, never run, and other HTML comments are dropped.
- The page's `# heading` is dropped in the app (the title shows instead). `##` and `###` headings get GitHub's anchors, so links like `manual/09-catalogue.md#products` in the feature map work in both places.
- Links between manual pages (`[Payment terms](11-payment-terms.md)`) become in-app links for readers who may open the target, and plain words for everyone else. Links to anything outside `docs/manual` (code docs, decisions, the Paystack guide) become plain words: the app never links into the repository. Web links open in a new tab.

## How it's served (D91)

| Piece | Where |
| --- | --- |
| Files bundled into the server at build time (Nitro server assets `manual` and `docsmap`); not in `.output/public` | `layers/manual/nuxt.config.ts` |
| Frontmatter, Markdown to HTML (`marked`), headings, links, `canRead`, `htmlFor`, `manualFor` | `layers/manual/server/lib/manualDoc.ts` |
| Pages rendered once per server start; who is reading | `layers/manual/server/utils/manualStore.ts` |
| `GET /api/manual[?for=<route>]`: the pages the caller may read, with sections for search; `match` is the section for a route | `layers/manual/server/api/manual/index.get.ts` |
| Each page as searchable blocks (its intro and each `##` or `###` section as plain text, with who may see it), built with the page | `ManualPage.blocks` in `manualDoc.ts` |
| Search over the whole text (#666): `readableBlocks()` (only pages and sections for this reader), `searchBlocks()` (below) | `layers/manual/server/lib/manualSearch.ts` |
| `GET /api/manual/search?q=`: up to 20 sections, best first, each with its page, heading and matching sentence | `layers/manual/server/api/manual/search.get.ts` |
| `GET /api/manual/:slug`: one page; 404 when the caller may not read it (the same as missing) | `layers/manual/server/api/manual/[slug].get.ts` |
| The view: Nuxt UI's `UPage`, `UPageAside`, `UPageHeader`, `UPageBody`, `UPageLinks`, `UNavigationMenu`, and search in `UCommandPalette` (the server's results, 200 ms after typing stops; empty, the pages) | `layers/manual/app/components/manual/ManualView.vue` |
| Back office `/admin/<org>/help/<page>`; Test Lab `/lab/help/<page>` (refused to non-testers by `2.lab-page.ts`) | `layers/manual/app/pages/` |
| The "?" on each back-office page (`HelpButton`, with `routePattern()` in its own small file); on /lab and the report screen a plain link | `layers/shared/app/components/HelpButton.vue`, `layers/shared/shared/utils/routePattern.ts` |

No `@nuxt/content`: its query endpoint is public by default and it needs SQLite at build and run time. The pages are trusted (they come from this repository), so the HTML is rendered with `v-html`; never feed it anything a user typed.

## Who reads what (D92)

`manualReaders()`: signed out is 401; `user.role = 'sys-admin'` reads everything; a person with a `tester` row (any status) reads `tester` pages; a member of any host organisation reads `host` pages, of any partner organisation `partner` pages. The check fails closed (503). The reader's set is the union of everything they are, not the organisation on screen.

## Search (#666)

Search runs on the server over every section's text, because the manual (about 37,000 words) is too big to send to a phone and sections for other readers must never reach it (D92). No AI, no index on disk: the pages are in memory once per server start.

- **The words:** lower case, accents off; stop words ("how do I …") dropped unless that leaves none; a light stemmer that gives every form of a word the same stem (plurals, then -ing or -ed, then a doubled last letter and a silent e: refund, refunds, refunded, refunding; booking and bookings; archive and archived). Typing, the last word as typed may be the start of a longer word ("refu", "cancell"). Each section's words and stems are made once per server start and kept beside the page.
- **Ranking:** first by how many of the words a section has in its heading or text (a word only in the page's title doesn't count, as it would leave no sentence to show). Among sections with as many, each word counts by how rare it is in what this reader may see, squared (so "refund" outweighs "guest"), in the heading, a little in the page title, and in the text with BM25's saturation and length (a short section that says it four times beats a long one that says it once); then the manual's order.
- **The sentence:** the one with the most of the words, rare ones counting more, cut to about 200 characters around the first; a match in the heading only shows the section's first sentence.
- A section hidden from the reader by `<!-- for: … -->` is not searched for them, so its words can't find it either.

## Ask Help (#666, D269)

"Ask how to do something" at the top of Help's home, off until `NUXT_HELP_ASK_ENABLED=true` and the concierge's key are set, and only for readers offered it (settings, D267; a tester only while active). `askHelpGate()` decides in order: switch, key, role, cap.

| Piece | Where |
| --- | --- |
| The settings as the code reads them (`ASK_HELP_DEFAULTS`, who is offered it), the instructions, the message, reading the answer, the cap | `layers/manual/shared/utils/askHelp.ts` |
| The settings on D268's pattern (`ASK_HELP_RULES`: bounds, on/off choices; `askHelpSettingsOf()` turns them back into true/false), D278 | `layers/manual/shared/utils/askHelpRules.ts` |
| The sections sent: Help's search over `readableBlocks()`, up to 5 and 12,000 characters | `layers/manual/server/lib/askHelpSections.ts` |
| The switch (`askHelpEnv()`: its own switch, the concierge's key, provider, model and stand-in) | `layers/manual/server/utils/askHelpEnv.ts` |
| Settings read as `rules.ask_help` (`getRules()`, kept 15 seconds; migration 0081 copied `help.ask` and its history there), the month, the status, `askHelp()`, the emails, the 30-day clear-out | `layers/manual/server/utils/askHelpService.ts` |
| `GET /api/manual/ask` (`{ on, provider }`), `POST /api/manual/ask` (`{ question }`, the site's own Origin) | `layers/manual/server/api/manual/ask.*.ts` |
| `GET /api/admin/ask-help` (audited): the switch, the month, the questions. The settings: `GET` and `PUT /api/admin/rules/ask_help` (two-step sign-in, a reason, the version read, D268) | `layers/manual/server/api/admin/ask-help/`, `server/api/admin/rules/` |
| The box (`ManualAskHelp`, asked after the page loads; the answer as text with `[n]` links, never HTML) and System → Concierge's card (`AdminAskHelpCard`) | `layers/manual/app/components/` |
| `help_question`, `help_spend` (RLS on, no policy) | `server/database/schema/askHelp.ts`, migration 0078 |

One question: signed out 401; off (switch, key, role) `{ ended: 'off' }`; 6 a minute per person (429); over the cap `{ ended: 'cap' }`; the sections chosen; the question counted under a lock on the person (past the day's limit `{ ended: 'limit' }`); one model call with no tools (the adapters leave an empty tool list out), 700 output tokens, 20 seconds; the answer read (`NOT_COVERED`, nothing, or no valid citation is "not covered"; citations to sections it wasn't sent are taken out); the row and the month updated; the alert or cap email claimed once. A provider failure is `{ ended: 'error' }`, counted. Nothing the person typed or the model wrote is logged.

## The "?" button

`HelpButton` takes the matched route's path (`/admin/:tenant_slug()/catalogue`), turns it into the feature map's form (`routePattern()` → `/admin/[tenant_slug]/catalogue`) and opens `…/help?for=<route>`. The server finds the first feature-map row naming that route whose manual page the reader may open (`manualFor()`), and the view goes to that page and section; with no match it shows the manual's home. So a page's help section is set in one place: its row's Manual column in `docs/feature-map.md`.

Add `<HelpButton />` to the `#right` slot of a new back-office page's `UDashboardNavbar`. On /lab's own pages use a plain `<UButton to="/lab/help?for=<route>">` instead, so /lab loads nothing more (measured: 266.2 KB → 266.5 KB gzip of scripts, no new file); new pages under /lab may use `<HelpButton lab />`. Guest pages never use either (D52).

## What's new (D93)

The files in `docs/unreleased/` and `docs/releases.md` are read the same way (server asset `docs`), each by `parseReleases()` (`layers/manual/server/lib/releases.ts`), Unreleased first, and served by `GET /api/whats-new` with the manual's readers. Pages: `/admin/<org>/whats-new` and `/lab/whats-new` (`ManualWhatsNewView`, Nuxt UI's `UChangelogVersions` and `UChangelogVersion`). No GitHub API: it works when the repository goes private (D73) and needs no token.

- `docs/unreleased/` holds one file per pull request, `<issue>-<short-title>.md` (D379, #799): what's on the test site (`develop`). `foldUnreleased()` (`layers/shared/shared/utils/unreleased.ts`) makes them one section, `## Unreleased`: by issue number, groups with the same label and readers joined, and one Retest list with one line per plan. The Test Lab's **what changed** and `scripts/fold-unreleased.mjs` read them through the same function. It is not a one-way door. `docs/unreleased.md`, where lines went before, comes first until the next release removes it. `releases.md` holds `## X.Y.Z — 29 Nov 2026 — Title` sections and is changed only by release pull requests (a Publishing door, D88). The date shows day-month-year.
- A group starts with a bold label alone on a line; `<!-- for: tester, host, partner -->` (or `everyone`) on that line names its readers. **Without it, only sys-admins see the group**, and a release's intro paragraph is for sys-admins only, so platform notes never reach hosts by mistake. The comment doesn't show on GitHub or in the release notes `release.yml` publishes.
- `**Retest**` lists the test-plan sections testers can run again, one line per plan, linking its file. Testers and sys-admins always see it, first, as "Test again".
- A release with nothing for the reader is left out. Links into the repository become plain words, and raw HTML is shown as text.

`tests/unit/manual/releases.test.ts` tests the behaviour on a fixture (so it holds after a release empties Unreleased) and checks only the shape of the real files.

## Checks

- Unit: `tests/unit/manual/ask-help.test.ts` (no section for sys-admins is ever sent for a tester's, host's or partner's question, even one made of its words; reading answers; the settings; the switch; no tool list to any provider).
- Smoke: "the manual: signed out…" (Ask Help 401 signed out, off for a user with no role); `scripts/ask-help-check.mjs` (admin group, the stand-in model on 4013): who is offered it (a paused tester isn't), the Origin, an answer linking a real section, what reached the model, not covered three ways, a provider failure, the day's limit, the cap with search still working, the counters, System's figures, the audited list, and saving: two-step sign-in, 422 out of bounds, of the wrong kind or missing, 409 stale, a save with its history and audit, and the host offered it after.
- Unit: `tests/unit/manual/search.test.ts` (the words, real questions on the real manual, staff pages and sections never searched for others).
- Unit: `tests/unit/manual/manual.test.ts` (frontmatter, staff pages, links, anchors, the "?" lookup, no Nuxt Content, /lab pages use only the link).
- Smoke: "What's new: signed out gets nothing…" (401, nothing for a user with no role, the sys-admin sees 0.1.0 drawn on the server) and the host owner's What's new without Platform or Retest.
- Smoke: "the manual: signed out gets nothing…" (401 signed out, nothing for a user with no role, 404 for staff pages, sys-admin reads them; search the same, and "refu" finds 3. Refund), "the manual for a host owner" (search finds Bookings › Cancelling for "how do I refund a guest") and the partner owner's (search never finds the staff section); `scripts/test-lab-check.mjs` checks a tester gets their pages and never a staff page, search included, and `/lab/help` is 404 for non-testers.
