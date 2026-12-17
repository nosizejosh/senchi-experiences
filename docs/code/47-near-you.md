# 47 Near you, anywhere (#131, D182)

Travel time from where the guest starts, on Home and on the /near pages, and planning from abroad. Design: the "Near you, anywhere (#131)" row of the v2 guest concepts canvas (A's chip, B's bands).

## Files

| File | What it does |
| --- | --- |
| `layers/catalogue/shared/utils/nearYou.ts` | Starting places, `travelMinutes()` (straight km × 1.3 at 60 km/h + 10 min), `shownMinutes()` (what the guest reads; the words, the bands and `?within=` all use it), `travelWords()`, `travelBand()`, `NEAR_KINDS` (no add-ons or transfers), `leavesAccra()` (the Friday line), `byTravel()`, `roundSpot()` (2 decimals), `hoursFromGhana()`, `clockWords()` and `tripClockNote()` (both ends of a trip across a clock change). Unit tests: `tests/unit/catalogue/near-you.test.ts` |
| `layers/catalogue/server/api/experiences/index.get.ts` | `place` on each card, from the product's `lat`, `lng` (#135's columns) |
| `app/pages/index.vue` | The chip beside Near you; the order and travel times once a place is chosen, read from `senchi:near-from` after the page loads |
| `layers/catalogue/app/components/NearYouSheet.vue` | Near me (geolocation only when tapped), the places, Planning from abroad (`senchi:fx`; **Cedis only** keeps `GHS`), and Close |
| `layers/catalogue/app/pages/near/[place].vue` | `/near/<place>`: bands, `?within=`, ItemList, canonical; noindex and no ItemList while nothing has a place |
| `layers/catalogue/shared/utils/geo.ts` | `nearUrl()`; the /near pages in the sitemap and llms.txt once a product has a place |
| `layers/catalogue/app/composables/useApproxPrice.ts` | The guest's currency choice before the browser's region (#195); one rates request a page |
| `layers/booking/app/pages/booking/[code].vue` | Ghana time, and the guest's clock over the trip's days when it differs |

## Privacy

The phone's place never leaves the phone: it is rounded and kept in `localStorage` with the chosen name, and the sorting happens in the browser. No maps or geocoding service is called.

## Checks

- `tests/unit/catalogue/near-you.test.ts`: the model, the words, the bands (checked against the words for every minute to 5 hours), rounding and the clocks. `tests/unit/catalogue/geo.test.ts`: the /near links in llms.txt and the sitemap only once something has a place.
- `scripts/seed-catalogue.mjs` gives the test stays a place where they have none (`seeds/test-stays.json`), so CI's /near pages have bands.
- The smoke test's guest pages (`/near/accra` in the axe and Lighthouse lists) and the sitemap step: `/near/accra` in the sitemap, its bands, ListItems and canonical, and 404 for a place we don't have.
