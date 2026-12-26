## 2026-12-26 — D382: Near you names where you are, on the phone, and our own map lets you put it right

- **Decision (Josh, #889; canvas "Near you says where you are", B):**
  - **The chip says the place:** "Near Tema"; "Near Larteh, 5 km out" from 5 km; "From Tema" when the guest chose it; "From your area" with no town within 25 km. Both distances are settings (System → Planner, Travel estimates).
  - **It opens as a road** from the guest to what's on: up to three towns, the nearest ones, with the time on their cards.
  - **One tap changes it** (Josh: "from 2 to 1"): the four towns nearest the guess are in the sheet, and tapping one closes it. Typing finds any other town. **Set it on the map** opens a map in the same sheet: tap, or drag the pin.
  - **After Near me the sheet stays open,** so the guest sees where I put them. After a choice of their own it closes.
  - **The name is worked out on the phone** (Josh: "On Phone"), from a list that loads with the sheet. The issue's `/api/near/place`, its outside geocoder and that geocoder's setting are not built: nothing about where a guest is reaches us or anyone else.
  - **The map is our own drawing:** Ghana's outline, Lake Volta, the rivers and main roads from Natural Earth (public domain), 15 KB, loaded when it is opened. It asks nobody, costs nothing, needs no key, and works with the content security policy as it is. Its lines are rough, so it goes no closer than about 25 km across; a place is kept only to a kilometre.
  - **Swapping in a map company is one line,** `MAP_TILES` in `layers/catalogue/app/lib/nearMap.ts`: our map uses the same projection, so its pictures land on the same places. A test fails until the privacy notice names the company.
  - **About 120 towns** ("as many town names to make this useful"). They are names only. A place with its own /near page is still added when a host or partner joins (D262).
  - **The airport is never a name for where someone is:** starting there puts an airport pick-up on the plan. Someone at Kotoka reads "Near Accra"; they choose Kotoka themselves.
  - **The planner** says where the guest starts beside the car that leaves from Accra, and to ask a person to be collected closer. The car and its price don't change.
- **Why our own map:** Josh asked for a free tier that is easy to swap, and whether there are great open source ones. Checked on 26 December 2026: MapTiler's and Stadia's free plans aren't for commercial sites; OpenStreetMap's own tiles aren't meant for them either. OpenFreeMap and Protomaps are open source and allow it, but both send vector tiles, which need a map library many times this drawing's size, and OpenFreeMap's server would see where guests look. For putting a pin to a kilometre none of that earns its place. A street-level map, if one is ever needed, would be Protomaps on our own storage.
- **Replaces:** D262's list of places under their regions in the sheet (a region now shows beside each town found); D182's "where you are".
