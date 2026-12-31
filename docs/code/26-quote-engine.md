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
  "pricedTotalPesewas": 140800, "totalPesewas": null, "perPersonPesewas": null, "depositPesewas": null,
  "balancePesewas": null, "balanceDueDate": null, "policy": { "slug": "day-trip", "name": "Day trip", "depositPercent": 100, "balanceDaysBefore": null, "refundTiers": [{ "minDaysBefore": 14, "refundPercent": 100 }, …], "cancellation": "Cancel 14 or more days before…" },
  "bookable": true }
```

- **`availability`:** one of `open`, `closed`, `full`, `on_request` or `too_short` (#215). `bookable` is false if any stop is closed or full. A stay's night also counts rooms already sold or held, with those sharing its space (`taken`, #274); a departure counts the places left on its own slot (`free`, #734): `startTimes` are those with room for the group (all of them when the day is `full`), `fullTimes` those without, `soldOutTimes` those nobody could book, and `soldOut` is true when that is the whole day.
- **Days (#201):** on a trip with `nights`, a stop in `stops` may be `{ "product": "dodi-island-cruise", "day": 1 }`: day 0 is the arrival date, `nights` the day you leave (larger days are kept to the last day; without `nights` every stop is on day 0). Each line carries its `day` and `date`, and availability is checked on that date. A stay (`night` basis) is checked on every night from its day, rooms counted per night against each night's capacity, and the worst night wins. Exceptions are loaded for the whole trip.
- **Weekday, weekend and peak nights (#209, D313):** a stop may carry `rates` (`stayRatesOf()` in `layers/catalogue/shared/utils/stayRates.ts`, from the columns in `stayRateColumns`: every query that feeds the engine a stay must select them). Each night takes the peak price in the stay's peak dates, else the weekend price on its weekend nights, else the weekday price. `amountPesewas` adds the nights; a line with more than one rate has `unitPricePesewas` null and `nightRates: [{ rate, nights, unitPricePesewas }]`, weekday first; a line whose nights are all the weekday rate has no `nightRates`. A company's card price replaces the weekend and peak prices. A stay on a later day counts the nights from its day. `peakMinNights` can make a stay `too_short`, naming the peak dates. What the partner is paid follows the nights as well: `nightsNet()` gives a total (`netPesewas`) when their rates differ, kept on the booking line.
- **Flights that share cars (#737, D333):** a pick-up's arrivals may carry `share: true` with their landing time `at`. `shareRides()` (`pickup.ts`) groups those of a day that land within `shareMinutes` (System → Planner), for the fewest cars, then the least waiting. The first to land has the ride's cars and price; the others' lines have `units` 0 and `amountPesewas` 0. Each has `ride: { n, first, last }`, and `note` says who waits.
- **A ride in several vehicles (#1083, D419):** `vehicleChoices()` (`server/utils/vehicleChoices.ts`) prices every published vehicle of the stop's host, ride and sort (into town, from the airport, to it) with one more `planDay()`, only when there are two or more. The answer's `vehicles`, by stop, has each one's `words`, `amountPesewas`, `why` it can't be taken, and `lowest`. Lines name the vehicle through `QuoteStop.unit` ("2 minibuses"). The public API is unchanged.
- **Shares (#207):** a stop may say how many of the group it's for, `{ "product": "senchi-f1", "guests": 8 }`, so units put together are each priced, and their rooms counted, for their own share. If any stay has a share, every stay must, and the shares must add up to `guests`, or the quote is refused with 400. `roomsFree(stop, date, nights)` gives the rooms free on every night (0 if a night is closed, Infinity for a stay with no schedule); `GET /api/stays/suggest` uses it.
- **Minimum nights (#215, D47):** a stay booked for fewer nights (from its day to the day you leave) than `minNightsOn(stop, arrival)` (the product's `minNights`, or the arrival weekday rule's when larger) is `too_short`, with `minNights` on the line and the note "At least 2 nights when you arrive on a Saturday" (or "At least 3 nights" from the product). `too_short` makes `bookable` false.
- **Totals:** `totalPesewas`, `perPersonPesewas`, `depositPesewas`, `balancePesewas` and `balanceDueDate` are null until every stop is priced. `pricedTotalPesewas` is the sum of the priced stops so far.
- **Deposit and balance (#32, D57, `splitPayment()`):** the deposit is the occasion's policy percent of the total, rounded up to the pesewa; the balance is the rest, due `balanceDaysBefore` days before the date (the arrival date for a trip). With a 100% deposit, no balance days, or a due date that is today or past (booking inside the window), everything is paid at booking: `depositPesewas` is the total, `balancePesewas` 0 and `balanceDueDate` null. "Today" is the server's date in Ghana. `policy` names the terms used, with its refund tiers and cancellation wording, so the Book sheet shows the terms the guest agrees to (#311).
- **What may come off (#1100, D493):** `MONEY_OFF` is the one list, in the order it is taken: `code`, then `organiser_reward`. `moneyOff()` takes them off a price, each at most what the ones before it left; `quoteDay()` uses it for a code, and the organiser's reward ([70](70-organisers.md)) for a booking whose people have paid. A new kind of money off is added there.
- **Worked examples (#32):** ten quotes with the seed prices and each policy, checked by Josh, are in the Claude Doc "Senchi quote worked examples" (https://claude.ai/artifact/ModTg18hqwnGciHX6Vy3kv) and pinned by `tests/unit/catalogue/quote-examples.test.ts`. Change one and the other must change with it.
- **What it never carries:** net rates, markups, partner contacts or any guest data. The response is `no-store`.

## Errors

| Code | When |
| --- | --- |
| 400 | Stay shares that don't add up to the group (#207) |
| 400 | Bad body, a past date, a date further ahead than System → Bookings allows (`horizonDays`, 548 days by default, #657), guests outside 1 to 200, more than 12 stops, a stop twice, or a stop that is neither the occasion's own nor published (D41; the body's `data.unavailable` names those stops, #168) |
| 404 | Unknown or hidden occasion |
| 409 | A coming-soon occasion |
| 429 | More than 60 quotes a minute from one address |

## Not yet

- Holds and booked counts against capacity: slice 3. Slots exist from #34 (`slot`, `slotDays` ahead, 120 by default); the quote reads the rules and exceptions, and the places left on each slot (#734).
- The public `/api/v1` version with OpenAPI: #118.
