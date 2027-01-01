# 85 Gates

Decisions D484 and D485 (#1307). The layer is `layers/gates/`; the tables are in `server/database/schema/gate.ts`. The test plan is `docs/test-plans/gates.md`.

**The rule:** a page or a message never says a side, a number of metres or a day that nobody gave.

## Where things are

| What | Where |
| --- | --- |
| Every word said about a gate; metres; turning it round; checking the answers | `shared/utils/gate.ts` (pure; `tests/unit/gates/gate.test.ts`) |
| The road's two ends, from our own towns | `shared/utils/roadEnds.ts`. Long, so no guest's page imports it |
| Reading and saving one; what is public | `server/utils/gates.ts` (`saveGate()` is the only writer) |
| Its photo: drawn, kept, sealed, deleted | `server/utils/gatePhoto.ts`, through `layers/files` |
| A link to pin one | `server/utils/gateAsk.ts` |
| A guest's own | `server/utils/guestGate.ts` |
| The page | `GateGuide.vue` (the words and both ways), `GateRoad.vue` (the drawing), `GateShow.vue` (the photo, whole screen), `GateCard.vue` (small) |
| Pinning one | `GatePin.vue` for a partner, `HostGate.vue` on a product, `ScoutGate.vue` in `layers/field`, `pages/pickup/[code].vue` for a guest |
| The public API and the MCP server | `v1Gate()` in `layers/catalogue/shared/utils/apiV1.ts`, from `/api/experiences/:slug` and `loadGeoRecords()`; only on sale (#1359, [31](31-public-api.md)) |
| Directions | `mapsLink()` and `phoneMaps()` in `layers/catalogue/shared/utils/maps.ts`; `useDirections()` on a page |

## Whose gate, and who may see it

```
/at/<business>/<product> ──▶ is anything of theirs on sale?
                              ├─ never was ──────▶ 404, the same as nobody
                              ├─ was, isn't now ─▶ "isn't taking guests now", nothing else
                              └─ yes ─▶ the product's own gate, else its business's
/gate/<token> ──▶ a guest's own: signed with the ride's day; opens then, stops some hours after the trip's last day
/pin/<token>  ──▶ may write one gate; its hash is in `gate_ask`
```

- A booking reads its stops' gates whatever is on sale now. Their photos are then at a **sealed** address (`?s=`), good for three days.
- `gate_select` lets members read their own organisation's gates, never a guest's (`kind = 'guest'`). `gate_ask` has no policy.
- The access log hides what follows `/pin/`, `/gate/` and `/private/`.

## Saving

`saveGate()` checks the words, draws and stores the photo before it locks anything, then writes in one transaction with its event (`gate.pinned` or `gate.changed`: ids and which answers, never the answers). It also:

- keeps `meeting_point`, `lat` and `lng` in step on the products that meet there (not transfers, extras or things ordered in a stay), so the planner's drives, the API and the calendar are right too;
- refuses an older page (`version`), except from somebody standing there with a new pin: they are right;
- sets `moved_on` when the pin moves further than the setting;
- asks for the old photo's copies to be deleted.

## With no signal

The page keeps itself, its photos and its script the first time it is opened (`gateKept.ts`), and `pwa-options.ts` asks the network first after that, so a gate that moved is right. `/pin/` is never kept. A guest's own gate is kept with its end beside it (`gateEnds.ts`): a small client plugin takes it off when any page is opened after that.

## Check it

```bash
SERVER_LOG=server.log NODE_ENV=test node scripts/gate-check.mjs   # everything above, on a phone; GATE_SHOTS=<folder> keeps pictures
node scripts/offline-check.mjs --only=scout                       # the scout's part, with no signal
node scripts/gate-page-fixture.mjs <product slug>                 # a gate for Lighthouse to measure
```

A partner's gate is a photo of a real place: a check draws its own, and none is in the repository.
