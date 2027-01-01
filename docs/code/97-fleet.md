# 97 Cars for hire

Decisions D527 and D528 (#1118), D529 (#1119) and D530 (#1120). The files are `fleet*` and `vehicle*` in `layers/catalogue/`; the tables are in `server/database/schema/fleet.ts`. Test plan: `docs/test-plans/rides.md`.

**The rule:** nobody is sent a car that can't go today, and nobody outside reads its plate but the guest it is coming for, from two hours before ([98](98-ride-prices.md#which-car-is-coming), D533).

## Where things are

| What | Where |
| --- | --- |
| Types, areas, plates, the three ways of pricing, papers, "can it go", the choices, and every word about them | `shared/utils/fleet.ts` (pure; `tests/unit/catalogue/fleet.test.ts`) |
| The limits, and which papers are needed | `shared/utils/fleetRules.ts` (`FLEET_RULES`, group `fleet`) |
| The two lists 82Brands keeps | `server/utils/fleetLists.ts` (settings `fleet.types`, `fleet.areas`) |
| Who may, adding, changing, papers, photos, 82Brands' answers, emails | `server/utils/fleetStore.ts`, the only writer |
| What a request may hold | `server/utils/fleetInput.ts` |
| A spreadsheet's rows into cars: columns, their words, what is wrong, what changes, our own sheet | `shared/utils/fleetSheet.ts` (pure; `tests/unit/catalogue/fleet-sheet.test.ts`) |
| The file itself, read and written in the browser | `app/lib/fleetFile.ts`, the only place with `fflate` |
| Saving rows, each answered by itself | `saveSheet()` in `fleetStore.ts`, `POST /api/org/vehicles/sheet` |
| A product's places from its supplier's cars | `server/utils/fleetSale.ts` (`syncFleetProducts()`), and at 00:25 each night `server/plugins/fleet.ts` |
| Pages | `cars/index.vue`, `cars/[id].vue` (`new` too), `system/fleet.vue`, with `FleetYard`, `FleetCarIcon`, `FleetPriceForm`, `FleetLists`; the sheet on the page `FleetGrid`, one price for several `FleetPrices`, a file `FleetUpload` |

## From a car to a place on sale

```
an owner adds a car ─▶ 82Brands' yes ─▶ papers checked ─▶ carGoes() today?
                        (a host's own: at once)               │
fleetChoices(): same type + seats + price = one choice ◀──────┤ the owner's yard
fleetCarsFor(product): same shape + seats = Max guests ◀──────┘
        └▶ syncFleetProducts() writes the count into schedule_rule ─▶ slots ─▶ quotes and holds as before
             0 ─▶ the product comes off sale (D167); nothing booked is touched
```

- Quotes, holds and bookings don't know about cars: they read places, as for everything else. So whatever changes whether a car can go calls `syncFleetProducts()`; whatever writes a product's days does too, so a number typed there doesn't last, and a day is open or closed.
- Two products that follow the same cars (a pick-up and a drop-off) each have all of them, as two products always have. One car for one trip as it is sold is #1122; as it is sent, `ride_car` (98).
- A new plate on a partner's car clears the yes on its papers, and 82Brands' answer names the plate the paper was read against (409 when it has changed).
- `asked` holds a change that waits. `cleared_at` is 82Brands' yes, or for a host the moment it was added.
- The price history is `setting_change` under `vehicle.price@<id>`, as a product's is (D326).

## A spreadsheet

```
file ─ readSheetFile() ┐                                              ┌ needs: a cell is wrong, or "is it this car of yours?"
paste ─ readDelimited() ┴▶ cells ─ matchColumns() ─▶ they confirm ─▶ carsIn() ─▶ checkRows() ─┼ add / change / same
the page's own sheet ───────────── rows ──────────────────────────────────────────────▲      └ left: on the list, not in the file
                                                               savesOf() ─▶ saveSheet(): addVehicle() / changeVehicle(), one by one
```

- In a row, a cell that isn't there (`undefined`) says nothing and changes nothing; one that is empty (`''`) was emptied by its owner on the page, and is asked for.
- `sameAs` is which car a row is: unset, its plate says; an id, that car; `null`, a new one for sure.
- `FleetUpload` keeps what the owner put right (`fixes`), which car a row is (`sames`) and the rows done with by the row's key, so going back to the columns loses none of it. `FleetGrid` stays mounted under an open file for the same reason.
- `saved` is what this same file has saved already, so its other rows neither ask about those cars nor change them.
- The page's checks are for the owner. `saveSheet()` runs every rule again and answers row by row; places are counted and 82Brands told once, at the end.
- A new column: `SHEET_FIELDS`, a line in `HEADINGS` (the particular before the general), `OUR_COLUMNS`, and a row in the tests.

## Somebody who applies with cars (#1120)

```
/signup ─▶ apply: "Cars for hire" ─▶ FleetApply: about ▸ cars ▸ left ▸ sent      org_application.kind = 'rides'
                                        │ the same routes, cars page and sheet     (home_area, reach)
                                        ▼
            System → Organisations: person, cars, papers ─▶ decideApplication()
                 clearApplicantCars(): each as it was read, or 409 ─▶ partner of 82Brands ─▶ papers checked ─▶ it can go
```

- `requireFleet()` lets an applicant in through `carApplicant()`: change cars while the application is theirs to edit, add papers until there is an answer, nothing once declined. The switch `ownersApply` is asked on every write, on sending and on the yes.
- An applicant's list is in no count: `syncFleetProducts()` reads only products a partner supplies, and `fleetWaiting()` only hosts and partners. Taking a car off deletes it, since it has no past.
- `carOwner` in `GET /api/org/profile` is a partner who applied with cars and works with no host; the menu, Home and Settings read it.

## Who may

| | Their own cars | Any owner's |
| --- | --- | --- |
| Member | reads | nothing |
| Owner, admin | everything; a host's price, type or seats with two-step sign-in and a reason | nothing |
| Sys-admin who isn't a member | reads | reads what waits, answers with two-step sign-in |
| A host whose partner it is, a scout, a guest | nothing | nothing |
| Somebody applying with cars: their owners and admins | change them until sent, papers until answered | nothing |

Routes: `/api/org/vehicles…?slug=` and `/api/admin/vehicles…`, `/api/admin/fleet/types|areas`. A paper's file is opened by 82Brands through its own route, which writes `file.opened`. RLS: members read their organisation's rows; only the server writes. A paper's file must be in its owner's own store, and the database refuses another's.

## Plates

`cleanPlate()` takes the old form (`GT 5512-20`) and the one DVLA issues from 1 February 2027 (`GR 3350-AD`), and `plateKey` is its letters and digits, once on a list. Don't put a plate in an address, an email, an event or an error: name the car by make and model there. `fleet-check.mjs` looks for its own plates in the guest pages, the public API, the event log and the server's log.

## Checks

`scripts/fleet-check.mjs` (all of the above, with a phone), `scripts/fleet-sheet-check.mjs` (a spreadsheet saved by a real program, in a browser), `scripts/car-owner-check.mjs` (signing up with cars, on a phone, to the yes), `rls-cross-tenant.mjs`, `api-cross-tenant.mjs`.
