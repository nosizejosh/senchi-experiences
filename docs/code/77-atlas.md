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
- A tip (#1110) or a lead (#1111) inserts with its `source` and calls `settle()`.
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

**No public route reads the atlas.** `tests/unit/field/atlas-private.test.ts` lists the files that may name its tables or use its functions; the guide (#1128) adds its own there. That includes places to stay: the guide, when it is built, will show one only once a scout has proved it (D486).

## What happened

`trace()` writes `atlas.added`, `.changed` (which answers, and the stage when it moved), `.merged`, `.separated`, `.contact_opened`, `.exported`, `.category_added`, `.category_changed`, `.category_retired`, `.category_back`, and `prospect.contact_opened`. All of `atlas.` is 82Brands' alone.

## Checks

`tests/unit/field/atlas.test.ts`, `atlas-private.test.ts`; `scripts/atlas-check.mjs` (smoke, admin group: who may, stages, merging, the grid, every public route and page read for a contact, a rate and a test note, the pages with axe; `SHOTS=<folder>` keeps pictures); `scripts/rls-cross-tenant.mjs`.
