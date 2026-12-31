# 47 Near you, anywhere (#131, D182)

Travel time from where the guest starts, on Home and on the /near pages, and planning from abroad. Design: the "Near you, anywhere (#131)" row of the v2 guest concepts canvas (A's chip, B's bands).

## Files

| File | What it does |
| --- | --- |
| `layers/catalogue/shared/utils/nearYou.ts` | Starting places, `travelMinutes()` (straight km × 1.3 at 70 km/h + 10 min), `shownMinutes()` (what the guest reads; the words, the bands and `?within=` all use it), `travelWords()`, `travelBand()`, `NEAR_KINDS` (no add-ons or transfers), `leavesAccra()` (the Friday line), `byTravel()`, `roundSpot()` (2 decimals), `hoursFromGhana()`, `clockWords()` and `tripClockNote()` (both ends of a trip across a clock change). Unit tests: `tests/unit/catalogue/near-you.test.ts` |
| `layers/catalogue/server/api/experiences/index.get.ts` | `place` on each card, from the product's `lat`, `lng` (#135's columns) |
| `app/pages/index.vue` | The chip beside Near you (`placeWords()`); the order and travel times once a place is chosen, read from `senchi:near-from` after the page loads (`keptPlace()`) |
| `layers/catalogue/app/components/NearYouSheet.vue` | The sheet (a `SlideSheet`, D351): the road from here, the towns nearby, typing a town, the map, Near me (geolocation only when tapped), Homecoming's start at Kotoka with no place yet, Planning from abroad (`senchi:fx`; **Cedis only** keeps `GHS`), Forget my place |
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
| `layers/catalogue/shared/utils/nearYou.ts` | Each starting place's `region`; `AIRPORT_SLUG`, `HOMECOMING_THEME`, `NEAR_FROM_KEY` |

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

## Near you says where you are (#889, D382)

Design: the "Near you says where you are (#889)" row of the canvas, B.

| File | What it does |
| --- | --- |
| `layers/catalogue/shared/utils/nearYou.ts` | `NearFrom` gains `found` (a spot from the phone or the map, not a choice) and `km` (how far from the town it is named by); `placeWords()` for the chip, `startWords()` inside a sentence, `keptPlace()` reads what the phone kept |
| `layers/catalogue/app/lib/ghanaTowns.ts` | About 120 towns; `nearestTown()`, `nameSpot()`, `townsAround()`, `searchTowns()`, `fromTown()` |
| `layers/catalogue/app/lib/nearRoad.ts` | `roadStops()`: what's on, gathered by town, the three nearest, furthest first; the road's shape |
| `layers/catalogue/app/components/NearYouMap.vue` | The map: a tap puts the pin, dragging the pin moves it, dragging the map looks around, + and − |
| `layers/catalogue/app/lib/nearMap.ts` | Its sums (web mercator), which names fit, `MAP_TILES` and `tilesFor()` |
| `layers/catalogue/app/lib/ghanaMap.ts` | The drawing, made by `scripts/near-map.mjs` from Natural Earth. Don't edit it |

**What loads when.** Home loads none of it. The sheet brings the towns; **Set it on the map** brings the map and its drawing (15 KB compressed).

**Adding a town.** One line in `ghanaTowns.ts`: name, latitude, longitude, and a rank if it should show on the map before you are close up. Compare two sources. Wikipedia has Dodowa and Atimpoku on the wrong side of the meridian, and GeoNames has an "Odumase Krobo" about 100 km from the real one, so that one is left out. The test finds a town outside Ghana, not one in the wrong part of it. Akosombo and Senchi are where our catalogue puts them, or the road would name a stop at Senchi "Atimpoku"; Wikipedia has Senchi town about 4 km further south.

**Never the airport.** `nameSpot()` can't return Kotoka: its slug puts an airport pick-up on a plan (`startsAtAirport()`). A guest in Accra gets it as one more button instead.

**In Accra.** `inAccra()` goes by distance (`accraKm`), not by name: Near me calls central Accra Osu, Dome or Awoshie. The planner's line and the Friday line both use it.

**Abroad.** `roadReaches()` is the box a drive to here makes sense from; a spot outside it is never kept.

**Using a map company instead.** Set `MAP_TILES` in `nearMap.ts`: the address of its pictures with `{z}`, `{x}` and `{y}`, the credit its licence asks for, its name, the picture size and the closest zoom. Our lines and names go and its pictures take their place; the pin, taps and names of places stay. The security policy already allows pictures from any https address. The privacy notice must then name the company, which `near-map.test.ts` checks, and `PRIVACY_VERSION` moves. Lock the key to our address in the company's dashboard. What was compared on 26 December 2026:

| | Cost | Commercial site | For our map |
| --- | --- | --- | --- |
| Our own drawing (used) | none | yes | nobody sees where guests look; main roads only |
| OpenFreeMap (open source) | none, no key | yes, with no promise it stays up | vector tiles: needs a map library and a wider security policy |
| Protomaps (open source) | our storage | yes, when we host the file | the best street map to own; the same library |
| OpenStreetMap's own tiles | none | not meant for it; can be blocked | one line to use, not to rely on |
| Geoapify | 3,000 credits a day free, with their credit shown | check their terms first | pictures: one line |
| Stadia Maps | from $20 a month | paid plans only | pictures: one line |
| MapTiler | paid plans | paid plans only | pictures: one line |

**Credits.** Natural Earth asks for none; GeoNames is CC BY 4.0. Both are named under the map.

## Places and real roads (#1270, D467)

With a map company chosen in System → Planner, typing also finds landmarks, hotels and addresses, and Home's cards and the sheet's road use minutes by the real road. All of it is [79 Places and roads](79-places.md). What changes here:

- `NearFrom` gains `spot` (a landmark, hotel or address: "You, at Accra Mall") and `visit` (a place whose company doesn't let it be kept, or shown on our map: the phone remembers the nearest town instead).
- `byTravel(…, known)` takes minutes by slug and falls back to `travelMinutes()`; `roadStops()` uses the minutes a card already has, so the road and the cards always agree.
- The /near pages, `/stays/near` and the planner keep the estimate (#1304).
- The public API and the MCP tools take the same places as `near` (D469, [31](31-public-api.md)): `layers/catalogue/server/utils/nearQuery.ts`.

## To, beside From (#1270, D470)

| File | What it does |
| --- | --- |
| `layers/catalogue/shared/utils/tripPlace.ts` | `NEAR_TO_KEY`, `DEFAULT_TO`, the words for both places, stays by town and by nearness, how far "near" reaches |
| `layers/catalogue/app/composables/useTrip.ts` | Both places, kept on the phone; `forget()` clears both |
| `layers/catalogue/app/lib/placeSaid.ts` | A town, or a place our scouts proved, in someone's words, for Tell me, the Stays door's box and the planner |
| `layers/catalogue/shared/utils/nearStops.ts` | The planner's stops with a place, how near a bed is to them, "closer to dinner" |
| `layers/catalogue/app/components/StayNear.vue`, `StaysMap.vue` | Stay near what you're doing; the map, on its tap |

- The road's stops in `NearYouSheet` count stays too, and tapping one sets To.
- `useRoadTimes()` takes From only: To is never sent (`trip-place.test.ts`, `places-check.mjs`), so times around it are our own estimate even with a map company chosen.
- **The planner's drive** is `driveByRoad()` in `dayLayout.ts`, to `driveStop()`, which also names it. `submitBooking.ts` keeps the minutes shown with the booking.
- **A new page that needs a place** takes it from `useTrip()` and never puts it in an address or a request. `flow-check.mjs` ("Where to") reads every request for both.

## Privacy

With our own list, the default, the phone's place never leaves the phone: it is rounded, named from our own list and kept in `localStorage` with that name, and the sorting happens in the browser. No maps or geocoding service is told of it; `scripts/flow-check.mjs` reads every request after **Near me** for the place or its name. **Places our scouts proved** (D483) come to the phone as a whole list when a sheet opens or Tell me offers places, and are searched there, for where a guest starts and where they are going (#1321). In a sentence `placeSaid()` reads only those whose name can mean one place (`oursOf()`), and takes them, and two of one name, out of the words an address carries. A name made of ordinary words ("Central Market") stays one of the guest's words, and so does any name typed before the list is here, as a place we have never heard of does. **When a map company is chosen** (D467), a place that is typed goes to our server, and so does the rounded area, for the road from it, if the sheet named that company before the tap (D468). The privacy notice then says so, names the company and has its own version.

## Checks

- `tests/unit/catalogue/near-map.test.ts` (#889): the towns, the names, the road, the map's sums, and a map company's pictures against the published tile formula. `scripts/flow-check.mjs` (smoke): the whole sheet on a phone, with axe on each view.
- `scripts/flights-check.mjs` (smoke test, money) and `tests/unit/catalogue/dropoff.test.ts`: the flight home from the quote to the booking page, a flight after midnight, the planner's car time against the booking's, and who sees a member's flight on a shared plan (#644).

- `tests/unit/catalogue/near-you.test.ts`: the model, the words, the bands (checked against the words for every minute to 5 hours), rounding and the clocks. `tests/unit/catalogue/geo.test.ts`: the /near links in llms.txt and the sitemap only once something has a place.
- `scripts/seed-catalogue.mjs` gives the test stays a place where they have none (`seeds/test-stays.json`), so CI's /near pages have bands.
- The smoke test's guest pages (`/near/accra` in the axe and Lighthouse lists) and the sitemap step: `/near/accra` in the sitemap, its bands, ListItems and canonical, and 404 for a place we don't have.
