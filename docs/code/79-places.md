# 79 Places and roads: one service, any map company

Decision D467 (#1270). A guest types a place to start from; the service finds it and works out the time by road. The Near you sheet and Home use it today ([47](47-near-you.md)).

The public API's `near` and the /near pages always use our own estimate (D469).

## Files

| File | What it does |
| --- | --- |
| `layers/catalogue/server/utils/placeService.ts` | **The one door.** An id that holds its own place goes out signed, and only ours is read back (D531). `placeService()` gives `suggest(typed, near?, session?)`, `locate(id, session?)`, `reverse(lat, lng)` and `roads(from, to[])`, each answering `{ by, answer }`; `placesNow()` for pages |
| `layers/catalogue/server/places/` | An adapter each: `builtin.ts`, `osm.ts`, `mapbox.ts`, `google.ts`, all `PlaceAdapter` (`types.ts`); `ask.ts` asks a company and turns any failure into a code |
| `layers/catalogue/server/utils/placeEnv.ts` | Which adapter, from the setting and the keys (`runtimeConfig.places`) |
| `layers/catalogue/server/utils/placeCache.ts` | What is kept, the month's count, the nightly clear-out (04:23), and the most rows a table may have |
| `layers/catalogue/shared/utils/places.ts` | The shapes, `PLACE_TERMS`, the companies' names and credits, `ghanaPostCode()` |
| `layers/catalogue/server/api/places.post.ts` | `POST /api/places`, the guest pages' one way in |
| `layers/catalogue/app/composables/usePlaceSearch.ts`, `useRoadTimes.ts` | What the sheet and Home ask, and when they don't |

## Use it on the server

```ts
const places = await placeService()   // for the business; a guest's question passes { told, address }
const { by, answer } = await places.roads(start, stops)   // [{ minutes, km }], in the order of `stops`
```

- **It doesn't throw when a company fails.** `by` says who answered; `builtin` is our own list.
- Never call an adapter or a company yourself, and never log what you pass in.
- A host's pin wins. Don't write a company's answer to a product or an organisation: Google's and Mapbox's terms don't allow it, and the pin is the host's.

## What happens

1. The setting names a company. No key, or our own list: the builtin adapter answers.
2. The start is rounded to about a kilometre, and ends within about 100 metres of each other are one road.
3. What is kept and in time is used. The rest is counted against R39, then asked.
4. After 3 seconds, a failure, or R39's limit, our own list answers. A company that is down or refuses the key is left alone for 30 seconds. `places.fell_back` is written once an hour for each company and reason, with the code alone.

**Ids** start with who gave them (`osm:…`). OpenStreetMap's and Mapbox's hold the place itself, so choosing one costs nothing; it comes back from the page, so it is read as something a stranger wrote.

**Only the company the guest was told of.** The page sends `told`, the company it named; if another is chosen since, our own list answers.

**When the page asks.** Never with our own list. Otherwise from the third letter, after a pause of 0.3 seconds, and not for one of our towns typed whole. Never with where Near me or the map put the guest (`chosenStart()`). Roads for a start chosen by name, and for Near me or the map when the sheet named this company as they tapped (`roadStart()`, D468): the start is kept with that company (`told`), so one from before, or from under another, sends nothing. They are asked again on each load of Home, as Google's and Mapbox's can't be kept.

## What their terms allow

Read on 30 December 2026. `PLACE_TERMS` is this table in code. **A person should read Mapbox's Product Terms before choosing it:** they are a PDF this session couldn't open, so nothing of Mapbox's is kept.

| | Suggestions | A chosen place | Roads | Where it says so |
| --- | --- | --- | --- | --- |
| OpenStreetMap, our server or Geoapify | no limit | no limit | no limit | [Geoapify](https://geoapify.com/products-and-services) lets its results be cached and stored. Credit OpenStreetMap |
| Mapbox | nothing | nothing | nothing | [Temporary geocoding](https://docs.mapbox.com/help/dive-deeper/understand-temporary-vs-permanent-geocoding/) is for the session; keeping needs the permanent kind, at $5 a thousand |
| Google | nothing | its point, 30 days (we keep 29: the clear-out is nightly); its id, longer | nothing | [Service terms](https://cloud.google.com/maps-platform/terms/maps-service-terms), Places API and Routes API: only latitude and longitude, and not with another company's map |

**Google's map rule matters for slice 4:** with Google chosen, its places can't go on our drawing or on Mapbox's or OpenStreetMap's map.

## Which company? The comparison

`scripts/place-providers.mjs` asks each company that has a key twenty things a guest might type, through these adapters. **Only our own list has been run:** the build session has no keys. Josh runs the rest in PowerShell, in the repository's folder, with the keys he has:

```powershell
$env:NUXT_PLACES_GOOGLE_KEY = Read-Host "Google key"
$env:NUXT_PLACES_MAPBOX_TOKEN = Read-Host "Mapbox token"
$env:NUXT_PLACES_GEOAPIFY_KEY = Read-Host "Geoapify key"
node scripts/place-providers.mjs --each
```

It makes about 25 look-ups a company, and up to about 120 for Google, where each line's place is a look-up too. All are inside the free allowances.

**What each finds** (2026-12-30)

| Who | Found of 20 | Missed | Accra–Senchi, minutes (known: 90) | Accra–Ada Foah (about 120) |
| --- | --- | --- | --- | --- |
| Google | not asked: no key here | | | |
| Mapbox (Geocoding) | not asked: no key here | | | |
| Mapbox (Search Box) | not asked: no key here | | | |
| OpenStreetMap, Geoapify | not asked: no key here | | | |
| OpenStreetMap, our own server | not asked: no key here | | | |
| Our own list | 7 of 20 | Accra Mall, Kempinski Accra, Osu Oxford Street, Aburi Botanical Gardens, Shai Hills, Labadi Beach, Kakum, Cape Coast Castle, Akosombo Dam, Dodi Island, Kumasi Kejetia, Wli Falls, GA-183-8164 | 106 (+16) | 131 (+11) |

**One look-up and one road a search, as #1270 costed it** (US$ a month, published prices)

| Searches a month | Google | Mapbox (Geocoding) | Mapbox (Search Box) | OpenStreetMap, Geoapify | OpenStreetMap, our own server | Our own list |
| --- | --- | --- | --- | --- | --- | --- |
| 10,000 | 0 | 0 | about 29 | 0 | about 10 | 0 |
| 50,000 | about 313 | 0 | about 149 | about 59 | about 10 | 0 |
| 200,000 | about 1,332 | about 675 | about 1,174 | about 109 | about 10 | 0 |

**A whole search as the site does it: 4 look-ups while typing, the place chosen, and roads to 3 different places** (US$ a month, published prices)

| Searches a month | Google | Mapbox (Geocoding) | Mapbox (Search Box) | OpenStreetMap, Geoapify | OpenStreetMap, our own server | Our own list |
| --- | --- | --- | --- | --- | --- | --- |
| 10,000 | about 185 | 0 | about 29 | 0 | about 10 | 0 |
| 50,000 | about 1,332 | about 175 | about 249 | about 109 | about 10 | 0 |
| 200,000 | about 4,873 | about 1,440 | about 1,534 | about 179 | about 10 | 0 |

- **The first cost table is #1270's sum; the second is what the site does.** A guest's search is several look-ups while they type, then a road to each different place on Home. There are 3 such places today, and each new area adds one.
- **Not in either table:** someone who comes back with a place remembered costs its roads again (3 today) on each load of Home, unless OpenStreetMap answers.
- **R39 starts at 10,000 look-ups a month:** about 1,250 searches at 8 look-ups each. For 10,000 searches, set it to about 80,000.
- Mapbox's matrix charges for at least two roads a question, so "one road" costs two there.
- Geoapify's look-ups are one credit each. One credit a road is our reading, to check in its dashboard.
- Our own server is #1270's US$5 to 10 a month and our hours, not a quote.
- Accra to Ada Foah in 120 minutes is a rule of thumb, not a source. Correct it in the script.

Prices: [Google](https://developers.google.com/maps/billing-and-pricing/pricing), [Mapbox](https://www.mapbox.com/pricing), [Geoapify](https://www.geoapify.com/pricing/).

## Choosing one

1. Put its key in Railway (`.env.example` names them). Server keys: lock each to its APIs in the company's dashboard.
2. System → Planner → **Finding places and roads**. The line under it says whether the key was found and how much of the month is used.
3. System → Rules → **R39** for the most a month.

Going back is the same choice. OpenStreetMap's kept answers stay and are used again; nothing else is lost.

## GhanaPost GPS addresses

`ghanaPostCode()` knows one (GA-183-8164). No stable public service reads them, so our own list says it can't; a company chosen is still asked.

## For the Rides epic (#1121, #1122)

- **#1121, pricing between two places:** `roads(from, to[])` gives km and minutes on the server, never from the phone. Keep the km and `by` on the booking, as `booking.rules` keeps the estimate, so a price never moves. An owner's base is a second start: one more question.
- **#1122, from and to:** `suggest()` and `locate()` are the two fields. "From" filled by Near me goes to the server to about a kilometre, once the page has said who hears it (D468). A pick-up needs the exact spot: that is a new question to the guest, and a new line in the notice.
- **Google's km can't be kept** beyond the answer, by its terms as read. If a ride's price must show its distance later, that points to OpenStreetMap or our own estimate.

## Checks

- `tests/unit/catalogue/places.test.ts`: each adapter against answers in its documented shape, with no network. They are written by hand: Google's and Mapbox's real ones may not be kept.
- `scripts/places-check.mjs` (smoke, rules): the route, its limit, the setting, the cache, failing over, R39, a phone, and no key or typed word anywhere.

## Gates

The last hundred metres aren't a map company's: a gate is pinned by somebody standing there (`docs/code/85-gates.md`, D484). Nothing about one is ever asked of, or sent to, a map company until a person taps **Directions**.
