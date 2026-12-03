# 26 Quote engine: pricing a day for a group (D39)

How the planner (#111) gets real totals. The rules themselves are in D39.

| File | What |
| --- | --- |
| `layers/catalogue/shared/utils/quote.ts` | `quoteDay(stops, { date, guests, nights, depositPercent })`, a pure function with no database access. Also `isIsoDate()` and `weekday()`. Unit-tested in `tests/unit/catalogue/quote.test.ts`. |
| `layers/catalogue/server/api/plan/quote.post.ts` | `POST /api/plan/quote`, public. Validates `{ theme, date, guests, nights?, stops? }`, loads the theme's bundle (or the guest's own `stops`, D41: each one of the occasion's stops or a published product) (published products only, the oldest per slug, as the guest pages do), each product's schedule rules and that day's exceptions, and the policy's deposit, then runs `quoteDay`. |

## The response

```json
{ "theme": "lake-day-out", "currency": "GHS", "date": "2027-03-13", "guests": 4, "nights": 1,
  "lines": [{ "product": "dodi-island-cruise", "label": "Island cruise on the Volta", "units": 4, "unitLabel": "4 people",
              "unitPricePesewas": 35200, "amountPesewas": 140800, "availability": "on_request", "startTimes": [], "note": null }],
  "pricedTotalPesewas": 140800, "totalPesewas": null, "perPersonPesewas": null, "depositPesewas": null, "bookable": true }
```

- **`availability`:** one of `open`, `closed`, `full` or `on_request`. `bookable` is false if any stop is closed or full.
- **Days (#201):** on a trip with `nights`, a stop in `stops` may be `{ "product": "dodi-island-cruise", "day": 1 }`: day 0 is the arrival date, `nights` the day you leave (larger days are kept to the last day; without `nights` every stop is on day 0). Each line carries its `day` and `date`, and availability is checked on that date. A stay (`night` basis) is checked on every night from its day, rooms counted per night against each night's capacity, and the worst night wins. Exceptions are loaded for the whole trip.
- **Totals:** `totalPesewas`, `perPersonPesewas` and `depositPesewas` are null until every stop is priced. `pricedTotalPesewas` is the sum of the priced stops so far.
- **What it never carries:** net rates, markups, partner contacts or any guest data. The response is `no-store`.

## Errors

| Code | When |
| --- | --- |
| 400 | Bad body, a past date, a date more than 18 months ahead, guests outside 1 to 200, more than 12 stops, a stop twice, or a stop that is neither the occasion's own nor published (D41; the body's `data.unavailable` names those stops, #168) |
| 404 | Unknown or hidden occasion |
| 409 | A coming-soon occasion |
| 429 | More than 60 quotes a minute from one address |

## Not yet

- Holds and booked counts against capacity: slice 3.
- The public `/api/v1` version with OpenAPI: #118.
- Start-time choice per stop: the planner UI.
