# 97 Cars for hire

Decisions D527 and D528 (#1118). The files are `fleet*` and `vehicle*` in `layers/catalogue/`; the tables are in `server/database/schema/fleet.ts`. Test plan: `docs/test-plans/rides.md`.

**The rule:** nobody is sent a car that can't go today, and nobody outside reads its plate.

## Where things are

| What | Where |
| --- | --- |
| Types, areas, plates, the three ways of pricing, papers, "can it go", the choices, and every word about them | `shared/utils/fleet.ts` (pure; `tests/unit/catalogue/fleet.test.ts`) |
| The limits, and which papers are needed | `shared/utils/fleetRules.ts` (`FLEET_RULES`, group `fleet`) |
| The two lists 82Brands keeps | `server/utils/fleetLists.ts` (settings `fleet.types`, `fleet.areas`) |
| Who may, adding, changing, papers, photos, 82Brands' answers, emails | `server/utils/fleetStore.ts`, the only writer |
| What a request may hold | `server/utils/fleetInput.ts` |
| A product's places from its supplier's cars | `server/utils/fleetSale.ts` (`syncFleetProducts()`), and at 00:25 each night `server/plugins/fleet.ts` |
| Pages | `cars/index.vue`, `cars/[id].vue` (`new` too), `system/fleet.vue`, with `FleetYard`, `FleetCarIcon`, `FleetPriceForm`, `FleetLists` |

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
- Two products that follow the same cars (a pick-up and a drop-off) each have all of them, as two products always have. One car for one trip is #1122.
- A new plate on a partner's car clears the yes on its papers, and 82Brands' answer names the plate the paper was read against (409 when it has changed).
- `asked` holds a change that waits. `cleared_at` is 82Brands' yes, or for a host the moment it was added.
- The price history is `setting_change` under `vehicle.price@<id>`, as a product's is (D326).

## Who may

| | Their own cars | Any owner's |
| --- | --- | --- |
| Member | reads | nothing |
| Owner, admin | everything; a host's price, type or seats with two-step sign-in and a reason | nothing |
| Sys-admin who isn't a member | reads | reads what waits, answers with two-step sign-in |
| A host whose partner it is, a scout, a guest | nothing | nothing |

Routes: `/api/org/vehicles…?slug=` and `/api/admin/vehicles…`, `/api/admin/fleet/types|areas`. A paper's file is opened by 82Brands through its own route, which writes `file.opened`. RLS: members read their organisation's rows; only the server writes. A paper's file must be in its owner's own store, and the database refuses another's.

## Plates

`cleanPlate()` takes the old form (`GT 5512-20`) and the one DVLA issues from 1 February 2027 (`GR 3350-AD`), and `plateKey` is its letters and digits, once on a list. Don't put a plate in an address, an email, an event or an error: name the car by make and model there. `fleet-check.mjs` looks for its own plates in the guest pages, the public API, the event log and the server's log.

## Checks

`scripts/fleet-check.mjs` (all of the above, with a phone), `rls-cross-tenant.mjs`, `api-cross-tenant.mjs`.
