# 78 From a sent pack to a tried product (#1106, D456), its listing's draft (#1104, D457), its papers (D489) and its photos (#1266, D490)

The files are `verify*`, `Verify*` and `packReading*` in `layers/field/`; the tables are `field_verify` and `field_photo` in `server/database/schema/field.ts`. For people: [78 Packs to check](../manual/78-packs-to-check.md). Test plan: Scouts C.

## One row each time a pack is sent

`field_verify` is one sending of one pack: `call` → `test` → `passed`, or `returned` (by us) or `taken_back` (by the scout).

**The database makes the row.** The trigger `field_verify_for_pack` adds one when `field_pack.status` becomes `submitted`, and ends an open one as `taken_back` when it becomes `draft`. So whatever sends a pack, it is in the queue. When we send a pack back, `back()` ends the row first, and the trigger finds none open.

| Constraint | Holds |
| --- | --- |
| `field_verify_open_idx` | one open row a prospect |
| `field_verify_tester_check` | the scout who sent it is never `called_by`, `tester_id` or `recorded_by` |
| `field_verify_passed_check` | nothing passes without a call and a test |
| `field_verify_fee_idx` | one fee a prospect, over all its rows. `earnFee()` holds it to one an experience, under its own lock |

Row-level security is on with no policy: only the server reads it.

`asked` keeps the checklist's lines as they were asked that day, so a later setting or pack never rewrites a test. `live_at` is scouts' pay's ([91](91-scout-pay-and-signing.md)). `draft` is what the Supply desk wrote, `wording` what a person confirmed (#1104).

## A send that arrives late

A phone keeps a send until it has an answer, and tries again. `POST …/pack/send` carries `seen`: the last time we sent the pack back that the scout had read. When we sent it back since, it is refused (409 `returned`) and the scout reads why first. A phone from before this sends no `seen`, and is taken at its word.

## Files

| File | What |
| --- | --- |
| `shared/utils/verify.ts` | Pure: the script, `CHECKLIST`, `judgeTest()`, how long it waits, `listingFromPack()` |
| `shared/utils/verifyRules.ts` | `VERIFY_RULES` (`rules.pack-checks`) |
| `server/utils/verify.ts` | The queue, one pack's page, and everything done to one, each through `act()` |
| `server/utils/verifyRead.ts` | What the scout reads (`checksFor()`), and the person's own copy (`checksHeld()`) |
| `app/pages/…/system/verify/`, `app/components/Verify*.vue` | The queue, the pack's page and its three cards |

`act()` locks the prospect's row, reads the pack's row again, and refuses whoever brought the partner (`broughtBy()`: today's scout and everyone who ever sent it, for every prospect that is the same experience in the atlas). Settings are read before the transaction ([74](74-scouts.md)).

## Routes (sys-admins)

| Route | What |
| --- | --- |
| `GET /api/admin/verify` | what waits, late first, and the last 20 finished |
| `GET /api/admin/verify/:id` | one pack: script, checklist, the pack, what went back before, the agreements. Never its contact ([D455](../decisions/D455-the-atlas-is-private-and-every-look-at-a-contact-is-written-down.md)) |
| `POST …/:id/call` | nobody answered, or the three points |
| `PUT …/:id/test`, `POST …/:id/test` | book it; write down how it went |
| `POST …/:id/back` | back to the scout outside a check |
| `POST …/:id/draft` | the Supply desk's draft from the partner's words: `{ draft }`, or `{ why }` when there is none |
| `POST …/:id/papers/:photoId/read` | the Supply desk's reading of a paper: `{ reading }`, or `{ why }` |
| `PUT …/:id/papers/:photoId` | what a person says the paper is, and its last day |
| `POST …/:id/papers/:photoId/record` | a confirmed paper becomes the partner's check: `{ seen }` |
| `POST …/:id/product` | the draft product, with `photos` or none; or `productId` for one that is there already |
| `POST …/:id/photos` | the pack's photos on a draft made before |

409 with `reason: 'moved'` means somebody did it first, and the page loads again. The price is chosen by its place in the pack (`rate`); one that is sent is refused.

## The draft product

`takeOnTested()` (`layers/catalogue/server/utils/partnerListings.ts`) writes an accepted `partner_listing` and calls the same `createFrom()` a host's yes does, in the caller's transaction. It sets `tested_on`, and leaves `rate_in_writing` false and `rate_is_estimate` true. `tieProduct()` (`atlas.ts`) puts the product on the atlas entry; `notToSell()` refuses first what the atlas says isn't for sale or is a product already. Nobody is emailed.

## The draft from their words (#1104, D457)

`field_pack.words` is a pack answer like the others ([74](74-scouts.md)). `draftListing()` (`server/utils/packReading.ts`) asks the desk with nothing locked, then takes the row again to keep the answer:

1. `askDesk()` with `supply.listing`, the words and the pack's included list in `outside`, and no tools.
2. `readDraftLines()` (`shared/utils/packReading.ts`) reads the five labelled lines. Anything else is refused.
3. `writesPrice()` refuses a draft with a price in it, with a currency or without.
4. `toLookAt()` lists, each time the page is read, the numbers the partner didn't give or said about money, words about paying, and the claims to check. It is a help for the reader, not a guard: a made-up fact with no number in it is for the person to catch.

`VerifyDraft.vue` shows it and hands it to the form, all four parts at once, so nothing of an earlier draft stays behind. Once a person has typed there, the button says it replaces that. Only `makeProduct()` writes `wording`. `alsoIncluded` goes after the pack's own list; `bring` ends the description.

## A paper read off its photo (#1104, D489)

Seven columns on `field_photo`. `reading` is the desk's; `paper`, `expires_on`, `confirmed_at` and `confirmed_by` are a person's, and `field_photo_confirmed_check` holds that none is there without the yes. They hang from the photo, so a pack sent again with the same photo keeps them.

`readPaper()` (`server/utils/packReadingPapers.ts`), as `draftListing()` does, asks with nothing locked:

1. `desk_may_read`: false unless the phone's app says it had the notice that lets an AI read a paper when it kept the photo (`told`, from `DO.photo()`, sent on by the page and by `sw.js`). An older app says nothing. `host_may_keep` (#1346) is the same for the copy a host keeps: `told` is 2 from an app whose notice says both, and 1 from one whose notice stopped at the AI.
2. `askDesk()` with `supply.paper` and the photo in `outside`, and no tools ([72](72-ai-gateway.md)).
3. `readPaperLines()` (`shared/utils/packReadingPapers.ts`) reads four labelled lines, and refuses anything else whole. The kind and the marks are from fixed lists; a mark counts with other words round it, and other words alone are refused. The day counts only when `paperDay()` reads the same one from the words the desk copied. A paper marked `two_dates`, `start_only` or `not_a_paper` has no day. Nothing else it wrote is kept.
4. `paperLooks()` says what to mind, each time the page is read.

`confirmPaper()` is the only thing that writes the kind and the day. It takes `seen`, when what the page showed was confirmed, and answers 409 `moved` when that isn't so any more. Both, and the card, need `papersKept` on. `papersOf()` is what the page reads; `papersHeld()` is the business's own copy.

### A confirmed paper becomes the partner's check (#1346)

D489 left this to be typed a second time on the partner's page. `recordPaper()` (`server/utils/verifyChecks.ts`) writes the `partner_check` ([D166](../decisions.md)) itself, for one paper at a time and only when somebody asks. The kind and the last day are the confirmed ones, `checked_on` is `tested_on`, and the document is a copy of the photo in the host's own store (`keepOrgFile()`, which Files' upload uses too). It looks under the pack's lock, copies with nothing locked, then looks again and writes the file's row, the check and the events together. When it can't, the copy is taken away again.

`paperCheck()` (pure) says whether one can be: a last day that hasn't gone, a yes to the checklist's `papers`, a kind that question is about (the licence and the insurance; a roadworthy or a hygiene certificate is recorded on the partner's page by whoever saw it), and `host_may_keep`, since the host's owners and admins can open what is in its Files. One of the same kind with the same last day is that check already, whoever recorded it, so nothing of ours has to remember which paper became which. Which host and partner is the product's agreement (`checksHome()`), and a product without one has none. Clearing the business takes the scout's photo; the copy in the host's Files is the host's record of its partner, as every check's is.

## The pack's photos on its draft (#1266, D490)

`photosOffered()` (`shared/utils/verifyPhotos.ts`) says which may be used, from who took each and the atlas's rights over all its reports (`photosFor()`). `makeProduct()` refuses a wrong choice before it makes anything. `putPhotos()` (`server/utils/verifyPhotos.ts`) runs after it: looks under the lock, draws each with `addListingPhoto()` with nothing locked, then looks again and writes them on the product and its listing together. When one can't be used none goes on, and the answer has which and why. A drawing that goes nowhere is swept the next night (`sweepListingPhotos()`).

It asks for a draft with no photos, made here: a product with no `partner_listing` of its own has none to hang them from.

## A test that fails (#1268, D490)

Nothing here tells anyone. `failedTests()` (`layers/rules`) reads `failed_at = 'test'`, once `failedOpens` was on when it was written down, and `triedAgain()` reads a pass. The record's subjects are the pack's entry and all it was merged into; its title names no business ([83](83-corrective-actions.md)).

## To change something

- **What the desk is told:** a new version of `layers/concierge/server/prompts/supply-listing.v1.ts`, never an edit ([72](72-ai-gateway.md)). Its five labels are what `readDraftLines()` reads.
- **What the desk is told of a paper:** a new version of `supply-paper.v1.ts`. Its labels and marks are `readPaperLines()`'s and `PAPER_LOOKS`.
- **A kind of paper:** `PACK_PAPERS`, the prompt, and `field_photo_paper_check`.
- **A line of the checklist:** a row in `CHECKLIST` and, unless it is safety, a key in `VERIFY_RULES`. The scout reads `back`. A line that goes keeps its key out of `backWords()`, so an old row still opens.
- **What the scout's fee needs:** `earnFee()`; scouts' pay reads `fee_earned_at` and `scout_id` ([91](91-scout-pay-and-signing.md)). The row goes when the business is cleared, so pay keeps its own line.
- **The share of packs right first time (R22):** `triedAndSpent()` ([91](91-scout-pay-and-signing.md)).

## What happened

`prospect.listing_drafted`, `.paper_read`, `.paper_confirmed` and `.paper_recorded` (which photo), `.photos_listed` (how many), `.call_tried`, `.call_passed`, `.test_booked`, `.test_passed`, `.sent_back` (`from`, how many points), `.fee_earned`, `.listed`. Ids and days; never a note.

## Checks

`tests/unit/field/verify.test.ts`; `scripts/verify-check.mjs` (smoke, admin group; `SHOTS=<folder>` keeps pictures); `tests/unit/field/pack-reading.test.ts` and `scripts/pack-draft-check.mjs` (smoke, browser group, with a stand-in model); `tests/unit/field/pack-papers.test.ts`, `verify-photos.test.ts` and `scripts/pack-papers-check.mjs` (smoke, browser group, with a stand-in model); `scripts/corrective-actions-check.mjs` for a failed test; the Supply desk's set in `tests/ai/sets/supply.ts`; `scripts/rls-cross-tenant.mjs`.
