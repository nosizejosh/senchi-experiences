# 41 Theme editor (#124)

System → Themes → a theme: edit a platform theme in the back office, preview it, and publish it. Decisions D120–D123. User guide: `manual/07-themes.md`. Design: the central design file, "Chosen · theme editor" (https://claude.ai/artifact/5oo6ptpayghAjjMLQGUJJv).

## Where things are

| What | File |
| --- | --- |
| List of themes | `layers/themes/app/pages/admin/[tenant_slug]/system/themes/index.vue` |
| The editor | `layers/themes/app/pages/admin/[tenant_slug]/system/themes/[slug].vue` |
| Rules (shared by page and server) | `layers/themes/shared/utils/themeRules.ts`: `themeRecordSchema`, `themeProblems()`, `contrastPairs()`, `bookableBlockers()`, `statusOrBundleChanged()`, `themeChanges()`, `canonical()`, `THEME_FONTS` |
| Server helpers | `layers/themes/server/utils/themeAdmin.ts` (guard, row ↔ record, loading, bundle states); `themeCache.ts` (`THEME_PAGE`, how the page is kept, #898; publishing clears it with `clearPublicCaches()`, as a catalogue change does, #906); `themePage.ts` (`buildThemePage()`, also used by the public theme API) |
| Tables | `theme_draft`, `theme_version` (`server/database/schema/catalogue.ts`, migration 0041) |

## The record

The editor works on a `ThemeRecord`: `name`, `status` (`bookable`, `interest`, `hidden`), `order`, `booking`, `policyPreset`, `startDay` (missing in drafts and versions from before #679: `withStartDay()` keeps the live one), `groupSize`, `defaultBundle`, `addOns`, `upsell`, `tokens`, `photoSet` and `content` (tagline, summary, intro, faqs, seo, interest, needs, media, and theme-specific keys such as `wording`, kept as they are). `rowToRecord()` and `recordToRow()` map it to the `theme` row. The database reorders jsonb keys, so records are compared with `canonical()` (keys sorted), never `JSON.stringify`.

## API (sys-admins only: 401 signed out, 403 otherwise)

| Route | Does |
| --- | --- |
| `GET /api/admin/themes` | Every theme, hidden ones too, with `hasDraft`, the last back-office `version` and, for a bookable theme, `unpublishedBundle`: its default-bundle products not published in any host's catalogue (`bookableThemesMissingProducts()`, #428, D135) |
| `GET /api/admin/themes/:slug` | `live`, `draft`, each bundle and add-on product's state (`published`, `draft`, `missing`), policy presets, fonts, the last 20 versions |
| `PUT /api/admin/themes/:slug/draft` | `{ record }` saves the draft (400 if the shape is wrong; rule problems are allowed in a draft). `{ fromVersion }` copies a published version into the draft |
| `DELETE /api/admin/themes/:slug/draft` | Discards the draft |
| `POST /api/admin/themes/:slug/publish` | `{ confirm: true, version, draftUpdatedAt }`. 400 unconfirmed; 409 no draft, no changes, someone published since `version`, or the draft was saved after `draftUpdatedAt`; 422 with `problems` or `blockers` (unpublished bundle items, a policy preset that doesn't exist). Otherwise one transaction with the theme row locked (both checks again inside it): new `theme_version`, theme row written, draft cleared; then the cached theme page, list and `geo-records` (sitemap, `llms.txt`) are dropped and the audit log gets `theme.publish` with the changes. A one-way door (D88) |
| `GET /api/admin/themes/:slug/page` | The theme page's data from the draft (or live), as guests would get it. Never cached. Read by `/<slug>?preview=draft` |
| `GET /api/admin/theme-products?q=` | Up to 12 products from every host whose name or address matches: name, kind, supplier, status, booking mode. No rates |

## Rules

`themeProblems()` returns problems grouped by editor section; publishing needs none. Shape and lengths; the four colour pairs at 4.5:1; a self-hosted heading font (any body font, D54); no prices in copy; a theme's `wording.avoid` words and `upsell.practicalOnly` extras; hero media that `cleanThemeMedia()` keeps; what each status needs. On the server, `blockersFor()` adds D121's bookable rule: a bookable theme's policy preset must exist, and when the status or bundle changes, every bundle product must be published somewhere. Products are matched by slug in any host, as the public theme page resolves them; a product unpublished later in Catalogue doesn't change the theme's status (its stop shows without a price). It is flagged instead (#428, D135): the themes list's `unpublishedBundle` and badge, a banner at the top of the editor from the live record and `products`, and in Catalogue `bookableThemes` on `GET /api/host/:slug/products/:id` (a line under Unpublish) and on the PATCH answer when a published product goes off sale (a toast), both from `bookableThemesWith()`, which names none while another host's product with the same address is on sale (the stop keeps that price).

## Seed (D120)

The theme upsert in `scripts/seed-catalogue.mjs` has `WHERE NOT EXISTS (SELECT 1 FROM theme_version …)`, so a theme published from the back office is never overwritten. New themes still come from the file.

## Preview (D122)

The phone frame is drawn with `<ThemeScope>` from the record on screen (Draft or Live). The full page opens at `/<slug>?preview=draft`; the guest page switches its fetch to the admin route for that query only, adds `noindex`, shows a "Draft preview" note and leaves out the structured data. (`?preview=1` stays the convention for draft products and partners; a theme's draft is a different thing, a copy of a live record.) Pages can't be framed (D27, D109), so there is no iframe.

## Checks

- `scripts/theme-bundle-check.mjs` (smoke step "A bookable theme flagged when a bundle product goes off sale"): on sale no flag; the product page names the bookable occasions; unpublishing answers with them and flags the theme; the theme stays bookable; a save that keeps it off sale says nothing; publishing again clears the flag.

- `tests/unit/themes/theme-rules.test.ts`: every seeded theme passes the rules; fonts match `nuxt.config.ts`; contrast, prices, avoided words, practical extras, media, statuses, the bookable rule, key order, change lists.
- `tests/unit/schema/rls-coverage.test.ts`: both tables have RLS on and no policy.
- Smoke, "System → Themes: edit a draft…": a draft never reaches guests; the draft page and API; publish refused unconfirmed (400) and stale (409); published, the public page shows it at once; one audit entry; the seed keeps it; a changed bundle with unpublished items and a failing contrast are refused (422); discard; a bad record is 400. The plain user's block: every route 403, the page and the draft page 404.

## Telling sys-admins about a lost bundle product (#485, D265)

The flag in System → Themes and Catalogue (D135) is also emailed. `runThemeBundleAlerts()` (`layers/booking/server/utils/themeBundleAlerts.ts`, queue `themes.bundle-alerts`, every minute, singleton) takes `bookableThemesMissingProducts()` and keeps one `theme_bundle_alert` row per theme and product while the gap lasts (`cleared_at` null; a partial unique index keeps it to one). A row whose gap is gone is cleared (never emailed if it was not told yet). One email to `attentionRecipients()` (D83) through the outbox (D88) carries the new gaps and, once, those still open System → Reminders' `themeBundleAgainDays` (3 by default, #660) (3) after their first email (`dueGaps()`, `layers/themes/shared/utils/themeBundleAlerts.ts`). Without an address or email set up the rows are marked `none` and not retried; a refused send waits 15 minutes. Theme and product addresses only. Checks: `tests/unit/themes/theme-bundle-alerts.test.ts`, `scripts/theme-bundle-alert-check.mjs` (smoke step "A bookable theme that loses a bundle product is told once, and once more").
