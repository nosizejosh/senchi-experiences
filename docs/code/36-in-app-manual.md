# 36 In-app manual: Help from docs/manual (#332)

Decisions D91 (how it's served) and D92 (who reads what). User-facing page: `manual/16-help.md`.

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
- **audience:** any of `tester`, `host`, `partner`, `sys-admin`. Sys-admins read every page. **A page with no audience is for sys-admins only**, so a new page never reaches testers by mistake. `tests/unit/manual/manual.test.ts` fails a page without a title, order or known audience, and fails if the staff pages (payments console, platform switches, security, audit log, themes, guest site, guest app, payment terms, Test Lab admin) are open to anyone but sys-admins.
- **A section for some readers only:** put `<!-- for: sys-admin -->` (or any audiences) at the end of a `##` or `###` heading line. That section, to the next heading at its level or above, is shown only to those readers and sys-admins, and its headings stay out of their search and "On this page". Use it for staff steps inside a page hosts or partners read, such as "Adding a host or partner (82Brands)". GitHub hides the comment, and the anchor ignores it.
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
| `GET /api/manual/:slug`: one page; 404 when the caller may not read it (the same as missing) | `layers/manual/server/api/manual/[slug].get.ts` |
| The view: Nuxt UI's `UPage`, `UPageAside`, `UPageHeader`, `UPageBody`, `UPageLinks`, `UNavigationMenu`, and search in `UCommandPalette` | `layers/manual/app/components/manual/ManualView.vue` |
| Back office `/admin/<org>/help/<page>`; Test Lab `/lab/help/<page>` (refused to non-testers by `2.lab-page.ts`) | `layers/manual/app/pages/` |
| The "?" on each back-office page (`HelpButton`, with `routePattern()` in its own small file); on /lab and the report screen a plain link | `layers/shared/app/components/HelpButton.vue`, `layers/shared/shared/utils/routePattern.ts` |

No `@nuxt/content`: its query endpoint is public by default and it needs SQLite at build and run time. The pages are trusted (they come from this repository), so the HTML is rendered with `v-html`; never feed it anything a user typed.

## Who reads what (D92)

`manualReaders()`: signed out is 401; `user.role = 'sys-admin'` reads everything; a person with a `tester` row (any status) reads `tester` pages; a member of any host organisation reads `host` pages, of any partner organisation `partner` pages. The check fails closed (503). The reader's set is the union of everything they are, not the organisation on screen.

## The "?" button

`HelpButton` takes the matched route's path (`/admin/:tenant_slug()/catalogue`), turns it into the feature map's form (`routePattern()` → `/admin/[tenant_slug]/catalogue`) and opens `…/help?for=<route>`. The server finds the first feature-map row naming that route whose manual page the reader may open (`manualFor()`), and the view goes to that page and section; with no match it shows the manual's home. So a page's help section is set in one place: its row's Manual column in `docs/feature-map.md`.

Add `<HelpButton />` to the `#right` slot of a new back-office page's `UDashboardNavbar`. On /lab's own pages use a plain `<UButton to="/lab/help?for=<route>">` instead, so /lab loads nothing more (measured: 266.2 KB → 266.5 KB gzip of scripts, no new file); new pages under /lab may use `<HelpButton lab />`. Guest pages never use either (D52).

## Checks

- Unit: `tests/unit/manual/manual.test.ts` (frontmatter, staff pages, links, anchors, the "?" lookup, no Nuxt Content, /lab pages use only the link).
- Smoke: "the manual: signed out gets nothing…" (401 signed out, nothing for a user with no role, 404 for staff pages, sys-admin reads them) and "the manual for a host owner"; `scripts/test-lab-check.mjs` checks a tester gets their pages and never a staff page, and `/lab/help` is 404 for non-testers.
