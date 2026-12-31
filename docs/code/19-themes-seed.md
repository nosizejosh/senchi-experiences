# 19 Themes seed

`seeds/themes.json` holds the launch themes (D2; PRD "Themes at launch"). Themes are data. `scripts/seed-catalogue.mjs` upserts the file into the `theme` table after every migration (`code/20-catalogue-schema.md`, Seeds), except a theme that has been published from System → Themes: from then on the back office owns it and the seed leaves it alone (D120, `code/41-theme-editor.md`). New themes still start here, by pull request. Test: `tests/unit/seeds/themes.test.ts`.

## Record

| Field | Meaning |
| --- | --- |
| `slug`, `name`, `order` | URL (`/lake-day-out`), display name, position on the home page |
| `status` | `bookable` or `interest` (page live, sign-up only) |
| `tagline`, `summary`, `intro` | Short line under the name; the answer-first summary that opens the page (also read by search engines and AI assistants); the first paragraph |
| `booking` | `instant`, `on_request`, `quote`, or `mixed` (items differ) |
| `groupSize` | `min`, `max`; `aboveMaxBy: "quote"` sends larger groups to a quote |
| `policyPreset` | `day-trip`, `standard`, `team-quote` or `group-stay` (D9, D14); presets live in `seeds/policy-presets.json` (#24) |
| `defaultBundle` | Items pre-selected when the guest picks the theme: `product`, `partner`, `label`, `booking`, optional `optional` and `quantity` |
| `addOns` | Products offered as extras |
| `upsell` | `offers` (whether extras are offered at all), `maxAtCheckout`; Funeral weekend: `offers: false`, `practicalOnly` list |
| `tokens` | `background`, `surface`, `ink`, `accent`, `accentInk`, `headingFont`, `bodyFont`, `radius`, written as CSS variables on `<html data-theme>` (TRD); `motion`: how its pages move, `lively`, `easy`, `crisp` or `still` (#113, D95, `code/37-motion-and-media.md`) |
| `photoSet` | Key for the theme's photos (Growth supplies them by 15 Feb); its own files go in `public/media/<photoSet>/` |
| `media` | Optional: the hero's `photo` (`src`, `alt`, `credit`) and `clip` (`src`, `seconds`), checked by `cleanThemeMedia` (#113, `code/37-motion-and-media.md`). Without it the page keeps its drawn postcard, or a stock hero until `stockUntil` |
| `faqs` | Question and answer pairs shown on the page and in structured data |
| `seo` | Page title (≤ 70 characters) and description (≤ 170) |
| `interest` | Interest-list themes only: button text and the consent wording stored with each sign-up |
| `needs` | Interest-list themes only: what must exist before the theme can open |
| Theme-specific | `baseThemes` (Anniversary or birthday builds on another theme), `guestAccent` (guest picks the accent colour), `companyLogo` (Team day-out), `helpLevels` and `wording` (Funeral weekend) |

`product` and `partner` keys (`dodi-island-cruise`, `dodi-world`, …) are defined in `seeds/partners.json` (#23); `tests/unit/seeds/catalogue.test.ts` fails a theme that points at a missing product, partner or preset. Add-ons waiting for a partner are listed there as `addOnsWithoutPartner` (#94).

## Rules the test enforces

1. **The D2 line-up, plus A stay at Senchi (D44):** exactly the eight bookable and three interest-list themes, unique slugs, orders 1 to 11.
2. **No prices anywhere.** A guest price comes from the partner's written net rate plus markup (PRD). No `price`, `amount`, `rate` or `pesewas` keys, and no "GH₵ 1,200"-style text.
3. **Contrast:** ink on background and surface, accent ink on accent, and accent on background all meet WCAG AA (4.5:1).
4. **At most two font families per theme** (self-hosted, TRD).
5. **Funeral weekend:** no upsell offers, add-ons only from the practical list (transport, food trays, laundry), and none of the words in `wording.avoid` (whole words) anywhere in its copy.

## Writing guidance

- British English, plain and specific. Answer first, then detail.
- Where it is: a stay, a night and rest are at Senchi or near the Volta, never by the lake or the water. A day out, a cruise and a riverside meal are at the lake and may say so. `where-senchi-is.test.ts` reads this file, and `occasion-lines.test.ts` every line of the four occasions that sell a night (#842, #875, D347).
- Never promise what a partner hasn't agreed in writing: confirmation windows (4 hours, 7am to 8pm, D8), deposits (50% for team quotes, D5), the booking-agent role (D7) and "licensed operators with life jackets" are the facts the copy may state.
- A theme turns `bookable` only when every default-bundle product has a written rate, terms on file and Josh's in-person test (D2). Until then it can launch with fewer items, or stay `interest`.
