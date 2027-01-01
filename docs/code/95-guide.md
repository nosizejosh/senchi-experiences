# 95 The guide

Decisions D514 to D516 (#1128). The files are `guide*` in `layers/field/`; the tables are in `server/database/schema/guide.ts`. The manual page is [95 The guide](../manual/95-guide.md), the test plan `docs/test-plans/guide.md`. The screens are the row "The guide, from the Atlas" on the design canvas.

**Two switches:** The guide, off (`GUIDE_RULES`, `rules.guide`), and the site's own bookings (`NUXT_PUBLIC_BOOKING_OPEN`). Until bookings open, a place on sale shows as Coming, and nobody is told.

## From the atlas to a page

```
atlas entry ──guideEntries()──▶ GuideFacts ──guideBlock()──▶ null, or why not
(atlas.ts, the one door)        (no contact, rate,                │
                                 pin, name or note)               ▼
guide_page: words, a slug, published ───────────────────▶ guideShown()
                                                                  │
      guideArea()   guideStory()   guidePhoto()   guideLinks()   tellGuideOpenings()
      the way in    a place        its photo      sitemap, llms, v1   who asked
```

| File | What |
| --- | --- |
| `server/utils/atlas.ts` `guideEntries()` | The only thing the guide gets from the atlas. `atlas-private.test.ts` fails if it gives a pin, a contact, a rate, a name or a note. `guideGivesAway()` says only whether some words name the contact or their number |
| `shared/utils/guideFacts.ts` | Pure, the server's: `guideBlock()`, the nearest town, slugs, `checkGuideWords()` |
| `shared/utils/guide.ts` | Pure, what the pages say and are given: kinds, steps, `guideFound()` |
| `shared/utils/guideHear.ts` | Hearing what somebody is after, by the atlas's own lists. Loaded with the sheet, never with the page |
| `server/utils/guide.ts` | What guests get, the counts, and System's words, publish and off |
| `server/utils/guideWaits.ts` | Tell me when: keeping an ask, and the job `guide.opened`, each minute |

**A page is worked out at each request** and never kept (`no-store`), so a no from whoever may give one takes it off at once. The sitemap and `llms.txt` ask too. A photo is kept for 5 minutes.

## Tables

| Table | What |
| --- | --- |
| `guide_page` | The words for guests, one for each entry, its address (`slug`, made when first published, never changed), `published_at`, and `opened_at`: when the job first saw it on sale |
| `guide_wait` | A number or an email, never both, with the sentence, the time and the notice's version. Forgotten, both are null and the row still counts |
| `field_area.guide_slug` | An area's address, `/guide/in/<slug>`, made with its first page |

Row-level security is on with no policy: only the server reads them. Merged entries keep their pages; of two, the one published first shows, and who asked on the other is told of it.

## The pages

`/guide` (the area with most to book), `/guide/in/<area>`, `/guide/<place>`. `GuideWay` is the way in and `[slug].vue` a place. They follow [22](22-public-pages.md) and [30](30-quality-gates.md); these keep them light:

- What was asked is in the address (`?kind=&what=&on=&for=`), so it works before the script comes. `readGuideAsk()` takes only what is on our lists, or a link could make the page say anything.
- `GuideDrawing` is drawn on the server and never hydrated.
- The map (`GuideMap`), the talk sheet and its word lists load when opened. The Tell me when sheet loads once the page is idle, so it opens with no signal.
- The worker keeps the pages and the answers, and a copy says how old it is.
- `app/assets/css/main.css` names `pages/guide` and `components/Guide*`: a guest component of the guide's has a name that starts with Guide, or its classes are never written.

## Adding something

- **A new fact on a page:** add it to `GuideFacts` only if a stranger may know it about a place that can't be booked. Otherwise it comes from the product's public page, once it is on sale.
- **A new kind:** it goes by its own name until `GUIDE_KINDS` has words for it, and gets the road until `GuideDrawing` has a scene.

## Checks

```bash
npx vitest run tests/unit/field/guide.test.ts tests/unit/field/atlas-private.test.ts
SERVER_LOG=server.log NODE_ENV=test node scripts/guide-check.mjs   # starts its own server; no other may run
node scripts/guide-page-fixture.mjs        # a made-up guide, for Lighthouse, axe and a look; --off takes it away
```
