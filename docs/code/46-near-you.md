# 46 Near you, anywhere (#131, D182)

Travel time from where the guest starts, on Home and on the /near pages, and planning from abroad. Design: the "Near you, anywhere (#131)" row of the v2 guest concepts canvas (A's chip, B's bands).

## Files

| File | What it does |
| --- | --- |
| `layers/catalogue/shared/utils/nearYou.ts` | Starting places, `travelMinutes()` (straight km × 1.3 at 60 km/h + 10 min), `travelWords()`, `travelBand()`, `byTravel()`, `roundSpot()` (2 decimals), `hoursFromGhana()` and `clockWords()`. Unit tests: `tests/unit/catalogue/near-you.test.ts` |
| `layers/catalogue/server/api/experiences/index.get.ts` | `place` on each card, from the product's `lat`, `lng` (#135's columns) |
| `app/pages/index.vue` | The chip beside Near you; the order and travel times once a place is chosen, read from `senchi:near-from` after the page loads |
| `layers/catalogue/app/components/NearYouSheet.vue` | Near me (geolocation only when tapped), the places, and Planning from abroad (`senchi:fx`) |
| `layers/catalogue/app/pages/near/[place].vue` | `/near/<place>`: bands, `?within=`, ItemList, canonical |
| `layers/catalogue/shared/utils/geo.ts` | `nearUrl()`; the /near pages in the sitemap once a product has a place |
| `layers/catalogue/app/composables/useApproxPrice.ts` | The guest's currency choice before the browser's region (#195) |
| `layers/booking/app/pages/booking/[code].vue` | Ghana time, and the guest's clock on the day when it differs |

## Privacy

The phone's place never leaves the phone: it is rounded and kept in `localStorage` with the chosen name, and the sorting happens in the browser. No maps or geocoding service is called.

## Checks

- `tests/unit/catalogue/near-you.test.ts`: the model, the words, the bands, rounding and the clocks.
- The smoke test's guest pages (`/near/accra` in the axe and Lighthouse lists) and the sitemap step.
