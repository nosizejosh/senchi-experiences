# 78 From a sent pack to a tried product (#1106, D456)

The files are `verify*` and `Verify*` in `layers/field/`; the table is `field_verify` in `server/database/schema/field.ts`. For people: [78 Packs to check](../manual/78-packs-to-check.md). Test plan: Scouts C.

## One row each time a pack is sent

`field_verify` is one sending of one pack: `call` → `test` → `passed`, or `returned` (by us) or `taken_back` (by the scout).

**The database makes the row.** The trigger `field_verify_for_pack` adds one when `field_pack.status` becomes `submitted`, and ends an open one as `taken_back` when it becomes `draft`. So whatever sends a pack, it is in the queue. When we send a pack back, `back()` ends the row first, and the trigger finds none open.

| Constraint | Holds |
| --- | --- |
| `field_verify_open_idx` | one open row a prospect |
| `field_verify_tester_check` | the scout who sent it is never `called_by`, `tester_id` or `recorded_by` |
| `field_verify_passed_check` | nothing passes without a call and a test |
| `field_verify_fee_idx` | one fee a prospect, over all its rows |

Row-level security is on with no policy: only the server reads it.

## Files

| File | What |
| --- | --- |
| `shared/utils/verify.ts` | Pure: the script, `CHECKLIST`, `judgeTest()`, how long it waits, `listingFromPack()` |
| `shared/utils/verifyRules.ts` | `VERIFY_RULES` (`rules.pack-checks`) |
| `server/utils/verify.ts` | The queue, one pack's page, and everything done to one, each through `act()` |
| `server/utils/verifyRead.ts` | What the scout reads (`checksFor()`), and the person's own copy (`checksHeld()`) |
| `app/pages/…/system/verify/`, `app/components/Verify*.vue` | The queue, the pack's page and its three cards |

`act()` locks the prospect's row, reads the pack's row again, and refuses whoever brought the partner (`broughtBy()`: today's scout and everyone who ever sent it). Settings are read before the transaction ([74](74-scouts.md)).

## Routes (sys-admins)

| Route | What |
| --- | --- |
| `GET /api/admin/verify` | what waits, late first, and the last 20 finished |
| `GET /api/admin/verify/:id` | one pack: script, checklist, the pack, what went back before, the agreements. Never its contact ([D455](../decisions/D455-the-atlas-is-private-and-every-look-at-a-contact-is-written-down.md)) |
| `POST …/:id/call` | nobody answered, or the three points |
| `PUT …/:id/test`, `POST …/:id/test` | book it; write down how it went |
| `POST …/:id/back` | back to the scout outside a check |
| `POST …/:id/product` | the draft product, or `productId` for one that is there already |

409 with `reason: 'moved'` means somebody did it first, and the page loads again. The price is chosen by its place in the pack (`rate`); one that is sent is refused.

## The draft product

`takeOnTested()` (`layers/catalogue/server/utils/partnerListings.ts`) writes an accepted `partner_listing` and calls the same `createFrom()` a host's yes does, in the caller's transaction. It sets `tested_on`, and leaves `rate_in_writing` false and `rate_is_estimate` true. `tieProduct()` (`atlas.ts`) puts the product on the atlas entry. Nobody is emailed.

## To change something

- **A line of the checklist:** a row in `CHECKLIST` and, unless it is safety, a key in `VERIFY_RULES`. The scout reads `back`. A line that goes keeps its key out of `backWords()`, so an old row still opens.
- **What the scout's fee needs:** `earnFee()`; #1107 reads `fee_earned_at` and `scout_id`. The row goes when the business is cleared, so #1107 keeps its own line.
- **The share of packs right first time (R22):** a prospect whose first row passed. #1107 brings that measure.

## What happened

`prospect.call_tried`, `.call_passed`, `.test_booked`, `.test_passed`, `.sent_back` (`from`, how many points), `.fee_earned`, `.listed`. Ids and days; never a note.

## Checks

`tests/unit/field/verify.test.ts`; `scripts/verify-check.mjs` (smoke, admin group; `SHOTS=<folder>` keeps pictures); `scripts/rls-cross-tenant.mjs`.
