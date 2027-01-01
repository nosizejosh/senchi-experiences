# 98 The price of a ride, and which car is coming

Decisions D531 and D532 (#1121), D533 and D534 (#1123). The files are `ridePrice*` in `layers/catalogue/` and `rideCar*` in `layers/tripdays/`; the cars themselves are [97](97-fleet.md). Test plan: `docs/test-plans/rides.md`.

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

## Which car is coming

| What | Where |
| --- | --- |
| Same, bigger or smaller; how long a car is out; when the plate shows; the words | `layers/tripdays/shared/utils/rideCar.ts` (pure; `tests/unit/tripdays/ride-car.test.ts`) |
| What can go, choosing, the question and its answer, the money back, rides with no car | `layers/tripdays/server/utils/rideCars.ts`. Only `tripDrivers.ts` writes `ride_car` besides: a driver typed over a choice ends it, and old drivers' names go |
| Reading a ride's cars, and what its guest may read | `layers/tripdays/server/utils/rideCarRead.ts` (`standingCars()`, `goingCars()`, `guestRides()`); the booking layer imports only this |
| What the ride costs in another car | `priceInCar()` in `ridePriceQuote.ts` |
| Pages | `partner/drivers/index.vue`, `partner/drivers/[line].vue`; the guest's `GuestRideCar` with `RideDrawing`, and "Look for" in `LiveDay` |

```
owner picks a car and a driver ─▶ chooseCar(): one owner at a time, what is free read again
   same or bigger ─▶ chosen ─┬▶ guestRides(): the car and a first name now
   smaller ─▶ asked ─▶ yes ──┤   plate and number only while plateOpen()
                  │     └─▶ car-money-back: System → Approvals, as whoever sent it
                  └ no, or 18:00 the evening before ─▶ needs a car again
   every car of the ride chosen ─▶ syncDriver() writes trip_driver ─▶ the message, two hours before (82)
```

- **A row stands** while `ended_at` is empty. It counts only while `for_date` is the ride's day, and an unanswered question only until `ask_until`; `standingCars()` says which (`chosen`, `asked`, `lapsed`). Nothing has to run for a question to close or a moved ride to need its car again.
- **`no`** is which of the ride's cars: a booking for two has 1 and 2, each chosen by itself.
- **A question holds its car:** it isn't offered elsewhere until it is answered or closes.
- **A car can stop being able to go** (off the road, a paper out of date, its ride at another time): `carProblems()` says so, and then the ride needs a car again. The guest doesn't read or get that car, its owner is emailed once when the message was due, and R27 counts the ride as not settled. Two rides that cross after one moved: the car stays with the one it was chosen for first.
- **Money back:** `smallerSum()`. What is new since an earlier yes (`off_pesewas` keeps all of it), and the part of it they paid when an offer code took some off. The payments it comes from are fixed with the yes, and a yes that couldn't be paid back is refused. One that can't be asked for, or that somebody declines, is an attention item.
- **No amount, size or fit comes from the request.** `back` is what the page showed, and another amount now is a 409.
- **Adding a place that shows a driver or a car to a guest:** read it from `guestRides()` or `driversOf()`, never `ride_car`, and never put a plate in an address, an email, an event, an error or a log. A chosen car's plate goes to the guest by the one message, which is kept out of the log like its number.

| Route | Who | Does |
| --- | --- | --- |
| `GET /api/partner/:slug/drivers` | its members | The rides, their cars, what each needs; a host's partners' rides with no car |
| `GET /api/partner/:slug/drivers/:id/cars?no=` | its owners and admins | What can go, what can't and why, and who can drive |
| `PUT …/cars` | its owners and admins | The choice, or the question |
| `POST /api/bookings/:code/ride-car` | the guest's signed link | Yes or no |

## For #1122


- **The switch** is `sellTrips`. One car for two rides at once is still possible (97), so it stays off until that is counted.
- **Each product is one vehicle and its seats.** `vehicleChoices()` prices each of a ride's vehicles for the same trip, with `fuelEstimatePesewas`, and lists them by the two together; `lowestVehicle()`, for the page before there are places, doesn't count the fuel yet.
- **No guest page sends `trip` yet:** the two fields, and "GHS X + about GHS Y fuel", are that page's.
- **Cars chosen for rides are known now:** `ride_car`, and `outFor()` for how long each is out.
- **Cars at different prices for one booking,** and cars already out that day (D531).
- **"From" can go stale** when a car's own price changes: work the product's price out again, or don't show it.
- **The day's layout** still gives any transfer one pick-up time and Accra's drive. `booking_line.trip.roads.minutes` has the real one.
- **The public API** drops `trip` from a stop (`noArrivals()`), so a ride priced by the trip can't be booked there yet.

## Checks

`scripts/ride-price-check.mjs` (each way in, the yes, prices to the pesewa, the booking and its move, a company's card, the switch, a phone and a laptop with axe), `scripts/ride-car-check.mjs` on its own server (who may, a car and a driver out, two at once, bigger and smaller, the yes and its money, the window, a moved ride, the evening before, the pages with axe, no plate in a log), `rls-cross-tenant.mjs`, `api-cross-tenant.mjs`.
