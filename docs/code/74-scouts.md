# 74 Scouts: a role refused by default, areas, prospects, packs and the phone

Decisions D441 and D442 (#1102), D443 and D444 (#1103). The layer is `layers/field/`; its tables are in `server/database/schema/field.ts` (migrations 0145 and 0146).

## Who is on the team

`member.role` is `owner`, `admin`, `member` or `scout` (`viewer` is defined and unused). The first four, with `viewer`, are `TEAM_ROLES` in `server/utils/permissions.ts`. **Any other value isn't on the team**, so a role added later is refused until someone decides otherwise.

| Asks who is on the team | Used by |
| --- | --- |
| `requireOrgAccess()` (`server/utils/orgKinds.ts`) | `requireHostAccess()`, `requirePartnerAccess()`, `requireOrgFiles()` and every `?slug=` organisation route |
| `getActiveOrgId()` (`server/utils/orgHelpers.ts`) | routes that act on the active organisation |
| `onTheTeam` (`server/utils/teamGate.ts`) | queries that read `member` themselves: who may read the manual, a listing's photo, a trail's preview, a teammate's photo |
| `refusedByTeamGate()` (the same file) | Better-Auth's `/organization/*`, from `hooks.before` in `server/utils/auth.ts`. `set-active` and `get-full-organization` answer any member with the whole team, emails included |
| `rls.is_org_member()`, `rls.user_org_ids()`, `rls.is_member_of_partners_host()` | every row-level policy |
| `server/middleware/1.org-context.ts` | back-office pages: a scout is sent to `/scout/<organisation>` |

Better-Auth compares ids as Postgres does, which reads capitals, braces and missing dashes as the same id, so `refusedByTeamGate()` refuses an id that isn't written as we write them.

**Who becomes a scout:** only a sys-admin's invitation to the platform organisation (`beforeCreateInvitation`), and never by a change of role or a transfer. One invited again starts on no area (`clearScoutAreas()`).

**Before rolling back** to a release older than this one, remove every scout in System → Scouts: the code before it lets any member of an organisation read.

**A new route needs nothing** if it uses one of the guards. A query that joins `member` to decide who may read something adds `onTheTeam`; `scouts.test.ts` fails one that doesn't. Never compare a role with `!== null`.

## A scout's own routes

`requireScout(event, action)` (`layers/field/server/utils/scoutAccess.ts`) lets in the scouts of the platform organisation and nobody else.

| Route | Does |
| --- | --- |
| `GET /api/scout/me` | where the person signed in scouts, or null |
| `GET /api/scout/:slug/home` | their areas, the kinds there are, and prospects with visits, packs and photos; the numbers the phone checks by; their Help |
| `POST /api/scout/:slug/prospects` | adds one; `id` is the phone's |
| `GET`, `PATCH /api/scout/:slug/prospects/:id` | reads or changes one: `change`, and `was`, what the phone showed for those answers |
| `POST /api/scout/:slug/prospects/:id/visits` | logs a visit; `id` is the phone's |
| `PATCH /api/scout/:slug/prospects/:id/pack` | changes some answers of the pack, with `change` and `was` |
| `POST …/pack/send`, `POST …/pack/take-back` | sends it when nothing is missing, with `seen`; opens it again |
| `POST …/photos`, `GET`, `DELETE …/photos/:photoId` | one photo of it or its papers; `id` is the phone's, and `told` says what its app's notice said of papers: an AI may read one (1), the host keeps a copy too (2) ([78](78-verify-and-test.md)) |
| `POST /api/scout/:slug/reports`, `…/check-ins` and theirs | a problem from the field, and a day out ([88](88-field-reports.md)) |

Every query in `prospects.ts` and `packs.ts` is by organisation **and** scout, so another scout's id is a 404. A pin put right keeps its area while it is still in it, closed or not; the status is worked out from all the visits in the order they were made; a change sent twice isn't a conflict. **Settings are read before the transaction**, never in it: with a cold cache that needs a second connection, and the pool has five. Refusals carry `data.reason`: `duplicate`, `outside`, `area_closed`, `changed` (with `now`, the answers that clash and nothing else), `day`, `check`, `id`, `sent`, `many`, `incomplete` (with `missing`), `declined`, `cleared`, `passed` (a pack we tried and passed isn't taken back or changed), `returned` (we sent it back since this phone looked: [78](78-verify-and-test.md)). The phone decides what to show by it. A request with an `x-scout` header is refused (403 `person`) from anyone but that person: what waits on a phone carries it.

Sys-admins: `/api/admin/scouts` (areas, people, prospects with their packs, photos, `find`) through `scoutOffice.ts`, and `POST /api/admin/scouts/prospects/:id/clear`. It says whether a prospect has a contact; `POST /api/admin/scouts/prospects/:id/contact` gives it and writes down who looked (D455).

**Every prospect is an entry in the atlas** ([77](77-atlas.md)), made by the database. `addProspect()` and `changeProspect()` end with `settleProspect()`, which merges it when we had heard of it. What they offer is `atlas_category` (D454): `checkProspect()` takes the kinds, and `FIRST_CATEGORIES` (the nine the migrations make, D486) is what a phone goes by until the server has told it.

## The pack

`layers/field/shared/utils/packs.ts` is the whole of it: the answers (`checkPack()`), what is there and what is missing (`packItems()`, both the phone's meter and `sendPack()`'s check), and which answers clash (`clashes()`). A new answer is a column, a line in `CHECKS`, and a part in `packItems()`. What is needed is `PACK_RULES`.

**Once it is sent** it waits for our call and test ([78](78-verify-and-test.md)). `check` on a prospect says where that is, and why a pack came back.

Photos go through `layers/files` (`fieldPhoto.ts`): drawn again, kept at `org/<organisation>/scout/<prospect>/<photo>.webp`. What a paper is and its last day, once a person confirmed them, are on its row too ([78](78-verify-and-test.md)). The row in `field_photo` makes one readable; taking it off deletes the row, and a job deletes the copy (below).

## How long a prospect is kept

`prospectClear.ts` (#1139, D442). `runProspectRetention()` runs every night (`field.retention`, 04:07) and clears each prospect past `prospectKeptUntil()`: months after `prospectLast`, the last anyone did with it by our own clock (the prospect, a visit, the pack, a photo), by the periods in force when it reached us (`retentionEras()`). `clearProspect()` does the same when the business asks: a sys-admin with two-step sign-in, naming it. What the scout earned for it is written down first ([91](91-scout-pay-and-signing.md)).

Both go through `clear()`: it locks the prospect, checks again, writes `prospect.cleared` and deletes the row; the visits, pack and photo rows go with it.

**The stored photos** go by a job, `field.photo-copies` (`photoCopies.ts`), queued in the same transaction that takes the row away: no lock waits for the store, and a store that refuses is asked again for about two days. Adding a photo queues one for ten minutes later, in case its row never came. The job never touches a photo whose row is there. Anything that deletes a `field_photo` row calls `queueCopies()`.

**The scout's phone:** anything sent for a cleared prospect, the same prospect sent again included, is a 404 with `reason: 'cleared'` (read from the event log), and the phone then drops all it holds about it (`scoutStore.forget`, and the same in the worker). What the scout still had to settle waits on the phone until they do.

**A new table or file about a prospect** hangs from `field_prospect` with `on delete cascade`. One that shows somebody still works on it is added to `prospectLast`.

## The phone

| File | Does |
| --- | --- |
| `shared/utils/phoneQueue.ts` | what can wait (`DO`), what waits for what (`holds`, `inOrder`), and the list with it done (`withWaiting`) |
| `app/utils/scoutStore.ts` | IndexedDB `senchi-scout`: `home`, `queue`, `photos`, `stuck` |
| `app/composables/useScoutPhone.ts` | keeps, sends, refreshes |
| `public/scout/sw.js` | keeps the page, and sends the same queue with the app closed |
| `app/plugins/scoutPage.server.ts` | leaves the session out of the page, which is kept |
| `app/pages/scout/[slug].vue`, `app/components/Scout*.vue`, `app/assets/scout.css` | the screens, each a step in the phone's own history |

**Help** (#1196) is the manual's own words: `home` carries the sections marked `<!-- for: scout -->` (`partsFor()`, `code/36-in-app-manual.md`), so they are kept with the rest and open with no signal. A scout still can't open the manual. Write such a section to the scout ("you"), with no link and nothing for the office.

The worker is plain JavaScript and repeats `holds`, `isLater`, `inOrder` and the store's name and version; `phone-queue.test.ts` runs the same tests on both. One sender at a time (a Web Lock), so a pack sent and taken back can't arrive the wrong way round; reports and check-ins go before everything else and need no turn ([88](88-field-reports.md)). Each answer from the server is the prospect as it is now, and takes the sent thing's place in the kept list in one step, so a signal lost right after a send never makes the phone forget it. Everything can be sent twice: the phone makes the ids, and a change that is already so is no change.

## Locks, in order

`addProspect()`: the scout, then the phone number, then the atlas (advisory locks). `changeProspect()`: the prospect's row, then the phone number, then the atlas. `logVisit()`, the pack and its photos: the prospect's row. Nothing takes a row after a phone number.

## What happened

`trace()` writes `prospect.added`, `.changed`, `.visited`, `.pack_changed`, `.pack_sent`, `.pack_taken_back`, `.photo_added`, `.photo_removed`, `.contact_opened`, `.cleared` and `field_area.opened`, `.changed`, `.closed`, `.reopened`, `.scouts_set`: ids, the category, the outcome and the status. A changed prospect or pack names the fields only; a pin is where somebody works.

## Checks

`tests/unit/field/`; `scripts/scout-check.mjs` (every route as a scout, with the same person as a member for a control); `scripts/rls-cross-tenant.mjs` (every tenant table as a scout); `scripts/lib/scout-phone.mjs`, part of `scripts/offline-check.mjs` (a day in the field with no signal, in a real browser: `--only=scout` runs it alone, `SCOUT_SHOTS=<folder>` keeps a picture of every screen).

## Their gate (#1307, D484)

A pack's `gate` is the rest of where guests meet them, beside its pin (`meeting`) and its line (`meetingNote`): the landmark and its pin, the side, the towns, how sure the phone was and the day. The photo is a `field_photo` with `is_gate`, one a pack; to the phone its kind is `gate`. `gateFromPack()` (`verify.ts`) makes it the partner's own when the product is made, or when the pack is linked to one in Catalogue already, unless either has a gate. The route's body lists each answer by name, so a new part of it is added in `pack/index.patch.ts` too.

**Guests are asking for these** (#1128, D516): `home.get.ts` gives `wanted`, the prospects whose place on the guide enough people asked about, with how many and never who, and `askedFor`, wanted places in their open areas that are no scout's yet, by their title on the guide and never the entry's own. The list shows them first ([95](95-guide.md)).
