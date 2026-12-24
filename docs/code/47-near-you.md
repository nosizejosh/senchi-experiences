# 47 Near you, anywhere (#131, D182)

Travel time from where the guest starts, on Home and on the /near pages, and planning from abroad. Design: the "Near you, anywhere (#131)" row of the v2 guest concepts canvas (A's chip, B's bands).

## Files

| File | What it does |
| --- | --- |
| `layers/catalogue/shared/utils/nearYou.ts` | Starting places, `travelMinutes()` (straight km × 1.3 at 60 km/h + 10 min), `shownMinutes()` (what the guest reads; the words, the bands and `?within=` all use it), `travelWords()`, `travelBand()`, `NEAR_KINDS` (no add-ons or transfers), `leavesAccra()` (the Friday line), `byTravel()`, `roundSpot()` (2 decimals), `hoursFromGhana()`, `clockWords()` and `tripClockNote()` (both ends of a trip across a clock change). Unit tests: `tests/unit/catalogue/near-you.test.ts` |
| `layers/catalogue/server/api/experiences/index.get.ts` | `place` on each card, from the product's `lat`, `lng` (#135's columns) |
| `app/pages/index.vue` | The chip beside Near you; the order and travel times once a place is chosen, read from `senchi:near-from` after the page loads |
| `layers/catalogue/app/components/NearYouSheet.vue` | Coming home for Homecoming? (start at Kotoka), Near me (geolocation only when tapped), the places under their regions (#540), Planning from abroad (`senchi:fx`; **Cedis only** keeps `GHS`), and Close |
| `layers/catalogue/app/pages/near/[place].vue` | `/near/<place>`: bands, `?within=`, ItemList, canonical; noindex and no ItemList while nothing has a place |
| `layers/catalogue/shared/utils/geo.ts` | `nearUrl()`; the /near pages in the sitemap and llms.txt once a product has a place |
| `layers/catalogue/app/composables/useApproxPrice.ts` | The guest's currency choice before the browser's region (#195); one rates request a page |
| `layers/booking/app/pages/booking/[code].vue` | Ghana time, and the guest's clock over the trip's days when it differs |

## Near you, next (#540, D262)

| File | What it does |
| --- | --- |
| `layers/catalogue/shared/utils/pickup.ts` | Airport pick-ups: `normaliseFlight()` ("kl589" → "KL 589"), `carsFor()` (the larger of people ÷ seats and big bags ÷ bags a car, 4 by default), `carWords()`, `childSeatsProblem()`, `cleanArrival()` (an arrival from the phone or a request), `arrivalMissing()`, `arrivalWords()` (the booking's line), `withoutFlights()` (a pricing request without flights), `AIRPORT_WAIT_MINUTES` (45 when the product doesn't say). Unit tests: `tests/unit/catalogue/pickup.test.ts` |
| `layers/catalogue/shared/utils/quote.ts` | A car stop with `arrivals` gives one line per arrival (`arrival` is its place), each on its own day for its own cars |
| `layers/catalogue/shared/utils/dayLayout.ts` | `expandArrivals()`; the first day's arrivals open the day, earliest first, each with a timed landing followed by its own drive from the airport after the stop's `waitMinutes` (`travelMinutes()` to the first stop with a place, as the guest reads it); later arrivals sit at their landing time; a stop pushed past 22:00, or a lunch past 15:30, by a flight has a clash |
| `layers/booking/shared/utils/tripCard.ts` | `linesToLayout()` and `lineForStop()`: a booking's lines laid out as the plan was (the arrival lines back on their pick-up), and each laid-out stop tied to its own line; the trip card (`/api/trips/:token`), the live day (`liveTrip.ts`) and the booking page use them |
| `layers/catalogue/server/utils/planQuote.ts` | `stops[].arrivals` on the plan request: only on a published pick-up, people within the group, children's seats within the product's; `arrivals` on the planned day for submit |
| `layers/booking/server/utils/submitBooking.ts` | Refuses an arrival with no flight or landing time, and on the guest site a pick-up with no arrivals; one line per arrival with `booking_line.arrival` and its landing time as the start time. `bookings/index.post.ts` takes a group's flights from the organiser's request; `agentPath.ts` drops arrivals from assistants |
| `layers/catalogue/app/components/PickupArrival.vue` | The planner's arrival card (lazy): flight, landing time and day, people, children's seats, big bags, the car or cars and their price |
| `layers/catalogue/app/pages/plan/[theme]/index.vue` | Starting from the airport (`startsAtAirport()`: Kotoka on the sheet, or Homecoming with no place chosen): the pick-up first on a fresh plan in place of the transfer from Accra, **Add the pick-up** otherwise; **Someone else lands at another time**; Book waits for every flight |
| `layers/booking/shared/utils/staff.ts` | `quoteRows()`, `quotePrefill()` and `shareAmount()`: a staff quote prices a pick-up as one row and shares it between its arrivals' lines |
| `layers/catalogue/shared/utils/nearYou.ts` | Each starting place's `region`; `placesByRegion()` for the sheet; `AIRPORT_SLUG`, `HOMECOMING_THEME`, `NEAR_FROM_KEY` |

The flight is guest data: the guest's booking page, the staff booking page and the pick-up partner's stops (Home, Trips and Today, for 30 days after the trip) show it (`arrivalWords()`); pricing requests, the quote, the public API, logs and audit details never do. A group's shared plan doesn't keep it (`checkPlan()` keeps only the stop); members' own flights are on `group_member.flights` (below). Forgetting a guest and the retention job remove `arrival.flight` (`guestData.ts`); the guest's copy has it. Products set **Picks up from the airport**, **Big bags a car**, **Children's seats** and **Minutes after landing** in Catalogue (a transfer priced by the car only; the database checks it). `scripts/pickup-check.mjs` (smoke test, money) proves the quote, the refusals, the public API taking no flights, the held cars, the booking's lines and the staff quote's sharing; `scripts/axe-check.mjs` checks the planner's arrival cards from Kotoka.

## The flight home and flights on a shared plan (#644, D298)

- **Product:** `product.airport_dropoff` and `dropoff_lead_minutes`; never with `airport_pickup` (the database checks it). Public options carry `dropoff: { bagsPerCar, childSeats, leadMinutes }`.
- **A departure is an `Arrival` with `out: true`,** so the cars, quote lines, staff quote and forgetting are the pick-up's. Its `day` in a request is the **flight's** day (up to one after the last); on a line it is the **car's**, with `startTime` when the car leaves and `arrival.nextDay` when the flight is the day after.
- **`carHome()`** (`dayLayout.ts`) works out the car's day, time and drive, for the layout, the planner's prices (`carDay`) and `planDay()`; `departureProblem()` says when it doesn't fit the trip. `layoutDay()` puts the cars after the day's stops and ends the trip at the airport; a booked one keeps its `carAt`.
- **Shared plans:** `act` with `do: 'flight'` writes the member's own `group_member.flights` (`{ in?, out? }`, each with its own **date**). `groupView().flights` has `mine`, `added` (a count) and `all`, which is null for anyone but an organiser. `flightsTogether()` puts the same flight's people together for the organiser's planner (`startingFlights()`).

## Sharing cars between flights (#737, D333)

- `Arrival.share` is the guest's yes, on each landing; the planner's **Share the cars** (`PickupShare.vue`, lazy, from the second arrival) sets it on all of them. It only offers: `shareRides()` decides, in the quote engine.
- `withoutFlights()` keeps the landing time of flights that may share, and still drops every flight number.
- The booking line's `arrival.ride` is `{ n, first, last }`; `linesToLayout()` and `layoutDay()` put one drive after the ride's last landing; `arrivalWords()` says it to the guest, the host and the driver.
- `planMove()` passes the booking's own rides (`arrival.ride`, `opts.rides`) and big bags a car, so a move never regroups flights. Their `unitLabel` says who has the cars and who rides, for the partner's messages.
- **Tests:** `tests/unit/catalogue/share-cars.test.ts` (against every way to split 300 random days), `scripts/pickup-check.mjs`.

## Privacy

The phone's place never leaves the phone: it is rounded and kept in `localStorage` with the chosen name, and the sorting happens in the browser. No maps or geocoding service is called.

## Checks

- `scripts/flights-check.mjs` (smoke test, money) and `tests/unit/catalogue/dropoff.test.ts`: the flight home from the quote to the booking page, a flight after midnight, the planner's car time against the booking's, and who sees a member's flight on a shared plan (#644).

- `tests/unit/catalogue/near-you.test.ts`: the model, the words, the bands (checked against the words for every minute to 5 hours), rounding and the clocks. `tests/unit/catalogue/geo.test.ts`: the /near links in llms.txt and the sitemap only once something has a place.
- `scripts/seed-catalogue.mjs` gives the test stays a place where they have none (`seeds/test-stays.json`), so CI's /near pages have bands.
- The smoke test's guest pages (`/near/accra` in the axe and Lighthouse lists) and the sitemap step: `/near/accra` in the sitemap, its bands, ListItems and canonical, and 404 for a place we don't have.
