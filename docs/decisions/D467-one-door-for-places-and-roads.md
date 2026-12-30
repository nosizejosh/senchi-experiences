## 2026-12-30 — D467: One door for places and roads, whichever company answers

- **Decision (#1270, slice 1 and the roads of slice 3; Josh's start prompt):**
  - **One service, `placeService()`:** `suggest()`, `locate()`, `reverse()` and `roads()` (one start, many ends, one question). Behind it an adapter each for OpenStreetMap, Mapbox, Google and our own list. How: `docs/code/79-places.md`.
  - **Who answers is a setting,** System → Planner, **Finding places and roads** (`rules.places`, D267). **Our own list of towns and the straight line (D275) is the default,** and what answers when a company has no key, is slow, fails or has used up its month. Josh picks another once the comparison has been run with keys: it needs them, and the build session has none.
  - **The most it may cost is R39** (D430): 10,000 look-ups a month, each road one. The route is open to anyone, so without a limit a script could spend our money. It is counted before a company is asked. Our own OpenStreetMap server isn't counted.
  - **What we keep is what each company's terms allow,** in code and not a setting (D193): OpenStreetMap, everything, with no end; Google, a chosen place's point for 30 days, its suggestions and its roads not at all; Mapbox, nothing.
  - **A host's pin is the host's.** Products gain a town, region, country and label, and organisations a pin with the same, for slice 2. Nothing here writes them.
- **Where this differs from the start prompt, for Josh to read:**
  - **Google's roads aren't kept.** The prompt had a cache for them. Google's terms name only latitude and longitude, for 30 days.
  - **Google's roads come from its route matrix,** not Compute Routes: the same price a road, and one question for them all.
  - **Mapbox's Geocoding finds no landmarks or hotels.** Version 6 has none; they moved to its Search Box API, which costs more. The adapter is Geocoding, as asked, and the comparison tries both.
  - **Near me and the map still send nothing.** D382 is Josh's: where a guest is stays on the phone. So a guest who taps Near me gets our own estimate, and the real road is for a start chosen by name. Changing that is his call, with the privacy notice.
  - **With our own list, the sheet asks the server nothing:** the same functions answer on the phone, faster and with no signal.
  - **A place from Google or Mapbox lasts for the visit.** The phone remembers the nearest town on our list instead, and it isn't put on our own map: Google forbids showing its places on another company's map.
- **What a company hears:** the words typed, and a start to about a kilometre. Never who asked: our server asks, so not the phone's address either. What was typed is kept only as a hash, and never in a log or an event. The privacy notice names the company from the setting.
- **Not covered yet:** the /near pages and the planner keep the straight-line estimate, so with a company chosen a card on Home and a /near page can differ by some minutes. Slice 2 and the rest of slice 3 (#1270).
- **Why:** the straight line says Accra to Senchi is 106 minutes where the brief says 90, and typing found 7 of the 20 places we tried.
- **Replaces:** D382's "the issue's geocoder and its setting are not built", for typed places only. The rest of D382 stands. Builds on D182, D267, D275 and D430.
