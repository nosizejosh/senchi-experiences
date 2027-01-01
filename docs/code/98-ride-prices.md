# 98 The price of a ride

Decisions D531 and D532 (#1121). The files are `ridePrice*` in `layers/catalogue/`; the cars themselves are [97](97-fleet.md). Test plan: `docs/test-plans/rides.md`.

**The rule:** the request says which places and how long to wait. Everything that makes an amount is read on the server, and the same sum shows a price and charges it.

## Where things are

| What | Where |
| --- | --- |
| The sum, a fixed price's reach, areas, the fuel estimate, what an owner may save, and the words | `shared/utils/ridePrice.ts` (pure; `tests/unit/catalogue/ride-price.test.ts`) |
| The settings, and the switch | `shared/utils/ridePriceRules.ts` (`RIDE_RULES`, group `rides`) |
| Places and roads, and what of them may be kept | `server/utils/ridePriceRoads.ts` |
| An owner's terms: saving, 82Brands' yes, history | `server/utils/ridePriceStore.ts`, the only writer of `ride_terms` |
| A trip's price for the quote engine | `server/utils/ridePriceQuote.ts` (`priceRides()`) |
| Pages | `cars/trips.vue` with `RidePriceDrive`; `system/fleet.vue`; the tick on a product's page |

## From two places to a booking

```
stop { product, trip: { from, to, waitHours? } }      ids from the place service, no km and no amount
  └▶ planDay() ─▶ priceRides()
        tripPlace()   each end, and what of it may be kept
        rideRoads()   base → pick-up, the trip, its end → base
        the owner's cars of the product's vehicle and seats that can go that day, one group a price
        ridePrice()   each group; the lowest (with its fuel estimate) that has enough cars
        guestPricePesewas()   our markup and Paystack's fee on what the owner is paid
  └▶ quoteDay()  as any car stop: units, places, the total
  └▶ submit copies `plan.trips` onto booking_line.trip
```

- **A product priced by the trip** has `trip_priced`, which needs `from_fleet`. Its price basis stays `car`, so units, places, holds and payouts work as they did; its own guest price is only the least a trip can cost (`leastOfCars()`), for "from", worked out when it is ticked or its price is worked out again. **Never charge it or show it without "from":** a new place that reads `guestPricePesewas` asks `priceVaries()`, which knows, and one that sells without `planDay()` leaves `tripPriced` products out, as `stopLines()` and the flat's menu do.
- **A trip that can't be had** (too far, no price for that day, not enough cars, no places given) closes the stop that day with `priceNote` saying why, so it can't be booked or asked for.
- **A moved booking, a weather change and the sales desk** pass the line's own trip and price (`tripsOfLines()`): it costs the guest, and owes its owner, what it did, while enough cars can go that day. Add it to any new caller of `planDay()` that prices a booking's lines.
- **Whose answer is kept.** `rideRoads()` asks only OpenStreetMap or our own estimate. A place from Google or Mapbox is found, used, and kept as the nearest town on our own list. An owner's base and routes are always our own towns.
- **A place's id is signed** when it holds the place itself (OpenStreetMap, Mapbox): `suggest()` marks it and `locate()` reads only ours, so nobody can send one town's name with another's point.
- **Look-ups count against one address (R39):** a route that prices a guest's stops passes `address` to `planDay()`.
- **A guest's places** go with their details: `forgetTrips()` in `guestData.ts`, and its export.
- **The quote's answer** has `trips`, by product: the two names, km, minutes, `waitHours` and `fuelEstimatePesewas`. Never what the owner is paid.

## Who may

Reading an owner's terms: its members, and sys-admins. Changing them: its owners and admins, with the version read (409). A partner's waits in `asked`. Answering: a sys-admin with two-step sign-in. RLS: members read their organisation's row; only the server writes.

| Route | Does |
| --- | --- |
| `GET`, `PUT /api/org/ride-terms?slug=` | The terms, what waits, one car of each sort and price, and the towns |
| `POST /api/org/ride-terms/roads?slug=` | The kilometres of a trip the owner tries; 60 a minute each |
| `GET /api/admin/ride-terms`, `POST …/answer` | What waits, in words, and the yes or no |

## For #1122

- **The switch** is `sellTrips`. One car for two rides at once is still possible (97), so it stays off until that is counted.
- **Each product is one vehicle and its seats.** `vehicleChoices()` prices each of a ride's vehicles for the same trip, with `fuelEstimatePesewas`, and lists them by the two together; `lowestVehicle()`, for the page before there are places, doesn't count the fuel yet.
- **No guest page sends `trip` yet:** the two fields, and "GHS X + about GHS Y fuel", are that page's.
- **Cars at different prices for one booking,** and cars already out that day (D531).
- **"From" can go stale** when a car's own price changes: work the product's price out again, or don't show it.
- **The day's layout** still gives any transfer one pick-up time and Accra's drive. `booking_line.trip.roads.minutes` has the real one.
- **The public API** drops `trip` from a stop (`noArrivals()`), so a ride priced by the trip can't be booked there yet.

## Checks

`scripts/ride-price-check.mjs` (each way in, the yes, prices to the pesewa, the booking and its move, a company's card, the switch, a phone and a laptop with axe), `rls-cross-tenant.mjs`, `api-cross-tenant.mjs`.
