# 77 The atlas: every experience we know of

Decisions D453 to D455 (#1109) and D486 (#1318). The files are `atlas*` in `layers/field/`; the tables are in `server/database/schema/atlas.ts` (migration 0152). The manual page is [77 The atlas](../manual/77-atlas.md), the test plan `docs/test-plans/atlas.md`.

## Tables

| Table | What |
| --- | --- |
| `atlas_entry` | One report of an experience: who told us, the scout's prospect it is (`prospect_id`), what the office typed, the product guests book, and the entry it was merged into (`merged_into`, `merged_how`) |
| `atlas_apart` | Two entries somebody said are two, the smaller id first |
| `atlas_category` | The kinds. Platform-wide; `key` never changes |

**Nine kinds come with the migrations:** the eight of D454, and `stay`, Places to stay (D486). `FIRST_CATEGORIES` (`shared/utils/scouts.ts`) is the same nine, what a phone goes by until it has heard from the server, and each has a drawing in `app/utils/scoutIcons.ts`; `scouts.test.ts` holds the three together. Started from a place to stay, a prospect has `stay` chosen already (`kindFor()`, `shared/utils/starter.ts`); no other use of a starter place says which kind it is.

Row-level security is on with no policy: only the server reads them.

**Two triggers on `field_prospect`:** `atlas_entry_for_prospect` makes the entry when a prospect is added, so no code has to remember; `atlas_entry_outlives_prospect` runs before one is deleted and keeps the entry of something on sale (its own product, or one it is merged with), by its name and kind, without pin or contact. **Clear one prospect a transaction:** each delete takes the atlas lock after its row, so a second row in the same one could wait for somebody holding it. The foreign key takes every other with it.

## One experience, out of its reports

`layers/field/shared/utils/atlas.ts` is pure and has all the rules:

| Function | Does |
| --- | --- |
| `groupAtlas()` | the rows as experiences: the one others were merged into first |
| `atlasFacts()` | what is known: for each answer, the first report that says, by what the office typed on it and then by its scout. Every line on what may not be sold or photographed is kept |
| `atlasStage()`, `atlasNext()`, `atlasOff()` | how far it has come, what the next stage waits for, and whether it counts in its area |
| `sameExperience()` | `sure` (merged by itself), not sure (asked), or null |
| `atlasCoverage()`, `coverageParts()` | the grid, and R23's measure |
| `checkAtlas()` | what is typed, tidied, or what to put right |

**The stage is never stored.** `packIn` is our call about a scout's pack, while it still holds, and the last test of one is `tried` on its prospect ([78](78-verify-and-test.md)). `tieProduct()` puts the product a pack became on its entry.

**A new answer** is a column, a line in `AtlasOwn`, `AtlasFacts` and `atlasFacts()`, a key in `FIELDS` (`server/utils/atlas.ts`) and `atlasFields` (`atlasBody.ts`), and a box in `atlasDraft.ts` and the page.

## The server: `layers/field/server/utils/atlas.ts`

- `settle()` merges an entry into the one it surely is. `addEntry()` and `changeEntry()` call it, and `settleProspect()` calls it inside a scout's own transaction.
- **An edit is refused** (422) when a merged report's own answer would still be what the entry says: `changeEntry()` reads the entry again after writing.
- `noLongerOne()` undoes a merge nobody chose when a scout corrects their prospect and the halves are no longer surely one.
- **One lock,** `atlas:<organisation>`, is held by every write to an entry, by the trigger that clears one, and by nothing else. It is taken after a prospect's row and phone number, before any entry's row.
- **Settings, kinds and the organisation are read before a transaction,** never in it: a second connection inside one can use up the pool ([74](74-scouts.md)).
- **A tip** (#1110, [92](92-spotter-tips.md)) comes in by `addTipEntry()`, a name and a kind, and never merges by itself. `provenTip()` gives it its pin and phone once somebody looked, `dropTipEntry()` takes out one that wasn't there. A lead is added by `addEntry()` with source `lead`, which refuses one we have (409), since it has no pin to be merged by.
- `openContact()` and `atlasExport()` are the only ways a contact leaves, and both write the event first.
- `atlasMeasure()` answers `atlas_coverage` for the measures (#1087), in the shape of D431's parts.
- `atlasBehind()` is what the control room lists behind that figure (#1246): each open area and kind for the share, the experiences' names and stages for one count, from the atlas as it is now. Never a contact, a rate or a note.

## Routes (sys-admins)

| Route | What |
| --- | --- |
| `GET`, `POST /api/admin/atlas` | the list, the grid and what might be the same; add one (`merged` when we had it) |
| `GET`, `PATCH /api/admin/atlas/:id` | one entry; change the answers sent. 409 when it was merged since |
| `POST /api/admin/atlas/:id/contact` | who to ask for, written down |
| `POST /api/admin/atlas/:id/merge` `{ into }`, `POST …/apart` `{ from }` | one experience, or two |
| `POST /api/admin/atlas/export` `{ ids?, reason }` | a CSV; two-step sign-in |
| `POST /api/admin/atlas/categories`, `PATCH …/categories/:key` | the kinds |
| `POST /api/admin/scouts/prospects/:id/contact` | the same tap on System → Scouts |

**A desk outside the app** with a token for it reads names, kinds, areas and stages, never a contact, a rate or a pin (D498), and can add an entry that is only heard of ([89](89-ops-api.md)).

**No public route reads the atlas but the guide's** ([95](95-guide.md)), and it gets only what `guideEntries()` gives: never a contact, a rate, a pin, a name or a note (D515). A contact comes with what to say first when a tip led us to them and nobody has told them (`heard`, D507). `tests/unit/field/atlas-private.test.ts` lists the files that may name its tables or use its functions. A place to stay is on the guide only once a scout has been there (D486).

## What happened

`trace()` writes `atlas.added`, `.changed` (which answers, and the stage when it moved), `.merged`, `.separated`, `.contact_opened`, `.exported`, `.category_added`, `.category_changed`, `.category_retired`, `.category_back`, and `prospect.contact_opened`. All of `atlas.` is 82Brands' alone.

## Leads (#1111, D499, D500)

What the atlas might want, for a yes or a no. The files are `atlasDiscovery*` and `atlasAsks.ts` in `layers/field/`; the page is `system/atlas-leads`.

| Table | What |
| --- | --- |
| `atlas_lead_page` | A page somebody pasted. `words` is null once read |
| `atlas_lead` | One proposal: `side` is `page`, `guests` or `desk`; `key` is its name as two are compared, one each; `waiting`, `accepted` with its `entry_id`, or `declined` with why |
| `atlas_ask` | One phone, one topic: a thing on `WISH_TOPICS` or `other`, a hash, one line a month with the first day it was asked |
| `atlas_lead_report` | A month's report, as it was made |

Row-level security is on with no policy.

- **The job** is `atlas.discovery`, 05:19 Accra, one at a time; **Look now** sends the same. `lookForLeads()`: last month's report, asks past their days deleted, guests' leads, then the pages. A report that can't be made stops nothing. Switched off, it only deletes: asks past `askDays`, and pages' words past `pageDays`.
- **`readPage()`** is the one model call: `askDesk()` for `supply`, prompt `supply.leads`, the page in `outside`, `staffReadingTools('supply')`. An answer that is no use is tried three nights. A provider that fails isn't the page's fault: no try is counted, the page goes behind the others, and two running end the look. A page is read only while there is room for all its leads.
- **`readLeads()`** (pure) holds the answer to the page. Nothing a model says is kept that hasn't been through it.
- **`noteAsks()`** is called by `conciergeService.ts` when the helper's `search_experiences` finds nothing. It never throws. `askTopics()` turns the search into things on `WISH_TOPICS`, or `other`, before anything is written.
- **`WISH_TOPICS`** is read for a search, for a guest's note (`topicsIn()`: from a "no" on, the rest of the sentence asks for nothing) and for the names of what is on sale (`answeredBy()`). **A new thing** is a line there: its topic, its kind, and how guests say it. Close the word's ends: "drumsticks" isn't drumming.
- **`wantedOf()`** drops what is on sale, then holds searches and wishes to `askedBy` each by itself.
- **`acceptLead()`** is the only way to an entry. It marks the lead inside `addEntry()`'s own transaction, so two at once make one entry and a stop leaves neither.
- **`deskLeadProblem()`** holds what `propose_atlas_lead` brings to `readLeads()`'s rules on people, prices and links.

| Route (sys-admins) | What |
| --- | --- |
| `GET /api/admin/atlas-leads` | the leads that wait, the pages without their words, the months |
| `POST …/look` | 202 and the job's id |
| `POST …/pages`, `DELETE …/pages/:id` | a page, or with an `id` the same one pasted again; off the list |
| `POST …/:id/accept` `{ name, category, areaId }`, `…/decline` `{ no }`, `…/back` | yes; no; a no taken back. 409 when it was answered |

`trace()` writes `atlas.page_pasted`, `.page_read`, `.page_dropped`, `.leads_proposed`, `.lead_accepted`, `.lead_declined`, `.lead_back`, `.leads_report`: counts and ids, never a topic. Checks: `tests/unit/field/atlas-discovery.test.ts`; `scripts/atlas-leads-check.mjs` (smoke, company group, with the stand-in model).

## Checks

`tests/unit/field/atlas.test.ts`, `atlas-private.test.ts`; `scripts/atlas-check.mjs` (smoke, admin group: who may, stages, merging, the grid, every public route and page read for a contact, a rate and a test note, the pages with axe; `SHOTS=<folder>` keeps pictures); `scripts/rls-cross-tenant.mjs`.
