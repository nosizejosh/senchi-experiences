# 84 Starter places, and our own

Decisions D482 and D483 (#1306). The files are `starter*` in `layers/field/`; the tables are in `server/database/schema/starter.ts`. The manual page is [84 Starter places](../manual/84-starter-places.md), the test plan `docs/test-plans/starter-places.md`.

**The rule:** starter places are scaffolding. Nothing a guest can reach reads them, and each one ends.

## A place's life

```
PlacesGH ──import──▶ starter_place (waiting)
                          │ a scout stands there and says…
      ┌───────────────────┼──────────────────────┬──────────────────────┐
 "put it on our map"  "could sell with us"   "it isn't there"   "we have it already"
      ▼                   ▼                      │                      │
  our_place         field_prospect ▶ atlas       │                      │
      └───────────────────┴──────────┬───────────┴──────────────────────┘
                 starter_place keeps its id and the outcome, nothing else
                                     ▼
               System → Finish: every row deleted, only ours is left
```

## Tables

| Table | What |
| --- | --- |
| `starter_place` | One of theirs. **Waiting:** whole, `outcome` null. **Settled:** `outcome` and `settled_at`, and every other answer null: a check in the database holds it to one or the other. Platform-wide |
| `starter_run` | Each import: pages, added, passed over, and why it stopped |
| `our_place` | What a scout proved. Belongs to 82Brands, filed under a scouts' area; `off_at` when the office took it off |

`outcome`: `place`, `prospect`, `not_there`, `have_it`, `double` (twice in the open data), `dropped` (the office let it go). Row-level security is on with no policy.

## Working with the starter table

- **Never read it for a guest, an agent, a price or a count.** `tests/unit/field/starter-private.test.ts` lists the three files that may name it.
- **Never copy from it into a record of ours.** The scout's own answers go in. The form shows the open data's name beside an empty box, so what is kept is what the scout read there.
- **Settle it with `settleStarter(tx, ids, outcome)`,** inside the transaction that makes ours. A new way to prove one (a tip, #1110) calls `notCopied()` and `inReach()`, then that: a scout settles only what is in an area of theirs.
- **A new kind** is a line in `STARTER_KINDS` (theirs → what we use it for) and another import. A new use is a line in `PLACE_USES`, a migration for the two checks and an icon in `scoutIcons.ts`.

## The import: `layers/field/server/utils/starterImport.ts`

Started from System alone: the `starter.import` job, never on a schedule. The run's row keeps it to one at a time, not the queue: a server killed half way leaves its job behind, and after five minutes without a sign of life it can be started again. A list for each kind, then the towns, 100 a page, slower than the 60 questions a minute they allow: about five minutes. Told to wait (429), it waits; no answer, or one that is cut off or isn't JSON, is tried four times, then it stops and says so. JSON in another shape stops it at once: no `data` list, no `next_cursor` (the last page says `null`), or a page that leads to itself. A page is written only while its run's row is held open, so nothing is written after **Finish** or a new start. What came in stays, and starting again carries on over it. At the end `tidy()` deletes what they no longer have, unless one list (a kind's, or the towns') came back empty or without more than half of what waits from it: then nothing is deleted, of any list, and the page says which (with two, the one missing the most, then by name, #1345). A kind that really has gone stops this step each time, and everything else still comes in, until a scout says those aren't there or the office drops them; **Drop** takes the whole group in a region, so look at what goes with it. After that it settles the second of two with one name within 300 metres, and settles what we proved already.

`starterFrom()` reads a stranger's JSON: id, name, kind, pin, town and region, each cut to size. Anything not whole, closed or outside Ghana is passed over.

**No key, and nothing about us is sent** but the site's name in the user agent. `NUXT_STARTER_TEST_BASE` is a stand-in for the check, on localhost and never in production.

## On the scout's phone

The home answer (`GET /api/scout/:slug/home`) carries `starter` (in their open areas, those nearest the middle first), `ours` (in all their areas) and `farMetres`. All of it opens with no signal. What they say waits in the phone's queue like the rest (D443), as `place`, `place-again` or `starter-gone`; an `add` carries `starter`. `placesWithWaiting()` shows it done at once. `public/scout/sw.js` has its own copy of the same rules.

Two scouts who prove one starter place both hear yes: the first is kept, the second is given it. So one that isn't sent yet can't be checked again. A check carries `was`, what the phone showed: a name the office put right since stands, and is never written over without saying so (409 `changed`).

## Routes

| Route | Who | What |
| --- | --- | --- |
| `POST /api/scout/:slug/places` | scouts | prove one; `starter` when it was on the list |
| `PATCH /api/scout/:slug/places/:id` | scouts on its area | check it again |
| `POST /api/scout/:slug/starter/:id/gone` `{ why }` | scouts on its area | `not_there` or `have_it` |
| `GET /api/admin/starter` | sys-admins | counts, the last import, ours |
| `POST /api/admin/starter/import`, `/drop` `{ use, region? }`, `/finish` `{ reason }` | sys-admins, two-step | bring in, let go of some, delete all |
| `PATCH /api/admin/starter/places/:id` | sys-admins | rename, take off, put back |
| `GET /api/places/proven` | anyone | ours: name, use, pin, region; a minute's cache. The guest pages ask through `useProvenPlaces()` ([47 Near you](47-near-you.md)) |

## Checks

`tests/unit/field/starter.test.ts`, `starter-private.test.ts`, `phone-queue.test.ts`; `scripts/starter-check.mjs` (smoke, admin group) goes through all of it with a stand-in for PlacesGH, a phone with no signal and a guest. **The real API hasn't been read by our code yet:** the build session's shell can't reach it. The shapes are from their published code, and two real records read in a browser on 31 December 2026 matched them.
