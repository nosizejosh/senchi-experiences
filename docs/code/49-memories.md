# 49 Memories: a group trip's private album (#133, D208 to D211, D240 to D243, D258, D259; the photographer's set #587)

The album is the group's photos and clips from one trip, private to the people on it, kept 13 months by default (System → Guests and data, D282) and then deleted for good. Built as concept B, the wall (D240): the "Memories B: the wall" screen of the v2 guest concepts canvas, with its add sheet and one-photo screen. The story (Phase 2) turns it into a short film the group can share; the photographer's set (#587) is built as below. Rules are in D208 to D211 and D240 to D243; the doors in `docs/code/35-one-way-doors.md`; tests in `docs/test-plans/memories.md`.

## What the guest does

| Step | Screen | Rule |
| --- | --- | --- |
| Opens **Memories** from the group page, from the trip's first day | The wall | A plain link for members. The first open on each phone gets it an album key with the group's token (D210, D243), only for someone who joined by the trip's last day; only phones with one see anything |
| Adds | Add to the album | Two rows that open the phone's own picker or camera app (file inputs; the site never asks for the camera, D209). Photos made smaller on the phone, everything sent through the phone's queue |
| Looks | The wall | Best of the day (most loved), everything newest first, chips for Mine, Clips and Loved, tap a face (D240) |
| Views, hearts, saves, marks **Not in our story**, removes | One photo | Remove: the adder or an organiser, after a confirmation; both stored copies go for good (D210) |
| Saves everything | Save all | One zip of every item, until the album ends (D210) |
| Asks for a note in a year | Remind me on this phone in a year | One push on the first anniversary (D211) |
| A surprise's guest of honour | `/m/<token>` | An organiser's invite: opens the album once, on the phone that taps it, for the album's invite days (7 by default, #662, D276) (D258) |
| The photographer's set | The wall's shelf **From your photographer** | On its own shelf above the wall; **Save the set**; **Show them in the main album** per person (#587) |
| Allows a photo of their own for public use, or takes it back | One photo: **Allow public use…** | Only while the content queue is on; everyone on the trip sees it, and anyone's Not in our story stops it until they put it back themselves (#1101, D512, [94](94-content-queue.md)) |
| The story and a public link | — | Phase 2 (D211) |

## Files

| File | What it does |
| --- | --- |
| `server/database/schema/memories.ts` | `memory_member` (a person in the album: the group member it is, role at issue, or `honour` for a surprise's guest of honour, D258), `memory_invite` (an organiser's one-time invite, hashed, 7 days), the photographer as an album member with no key (`memory_member.partner_organization_id`, #587), each person's **Show them in the main album** (`show_partner_in_main`), an item's photographer (`memory_item.supplier_organization_id`, on the partner shelf only), `memory_key` (one per phone, hashed, up to 5 a person, D243), `memory_item` (kind, shelf, stop, taken time, size, type, both object keys, the phone's own id, Not in our story and who set it), `memory_heart`, `memory_reminder` (a push address, whether the number was allowlisted, when the note went). No `organization_id`; RLS on, no policy (migrations `0065_memories.sql`, `0071_honour_invite.sql` and `0072_photographer_set.sql`, six tables; `product.delivers_photos` marks a photographer's product). `memory_item` restricts deleting its plan or member: only `destroyMemory()` removes it |
| `layers/memories/shared/utils/memories.ts` | The rules both sides use: limits, `sniffMemoryType()`, `isoMediaSeconds()`, `albumState()`, `stopAt()`, `takenTime()`, `creditName()`, `wall()`, `mayDestroy()`, `anniversaryOf()`, `anniversaryText()`, `scrubMemory()` (hidden details out of photos and clips, D243), the words refusals show. Unit tests: `tests/unit/memories/memories.test.ts` |
| `layers/memories/server/utils/memoryData.ts` | `requireAlbum()` (every album route's first line: the key, then the album, else 401 or 404), the cookie (`setAlbumCookies()`, D241), `issueKey()` (a key per phone, only for someone `onTheTrip()`), `albumStamp()` for `?since=`, `albumView()` (what the page shows, credits and faces), `albumItem()`, `itemCounts()` |
| `layers/memories/server/utils/memoryInvite.ts` | The guest of honour's invite (D258): `peekInvite()` (the page; spends nothing) and `redeemInvite()` (the tap: claims the invite and issues the phone's key in one transaction) |
| `layers/memories/server/api/memories/[code]/invite.post.ts` | `POST /api/memories/:code/invite`: an organiser of a surprise makes the link; a new one ends unused ones |
| `layers/memories/server/api/album-invites/[token].get.ts`, `.post.ts` | The invite read, and spent by Open the album |
| `layers/memories/server/utils/memoryStore.ts` | The files layer's private store (`orgFileStorage()`, D165), `checkItem()` (bytes, sizes, a clip's own length), `addItem()` (stripped with `scrubMemory()` before it is stored; the same phone's retry answers the same item; the limits under an advisory lock; objects deleted again if the row isn't added) |
| `layers/memories/server/utils/destroyMemory.ts` | The only code that deletes an item: both objects, then the row, then an audit row with ids (a door) |
| `layers/memories/server/utils/memoryForget.ts` | For System → Guests and data (D259): `albumItemsAdded()` counts what each group member added; `forgetAlbumPeople()` destroys it through `destroyMemory()`, then their album member (hearts, keys, reminders with it) |
| `layers/memories/server/utils/memoryPartner.ts` | The photographer (#587): `partnerPhotoSets()` (its stops whose product delivers photos, on paid bookings made from a shared plan), `requirePhotographer()` and `requirePhotoSet()` (the partner's own people; owners and admins to change), `partnerAlbum()` (its keyless album member, only while the album is open), `partnerItems()` and `partnerItem()` (only its own) |
| `layers/memories/server/api/partner/[slug]/photo-sets/…` | The photographer's sets, one set, adding (the guests' checks, its own limit of 200), its items' bytes, taking one back through `destroyMemory()` |
| `layers/memories/server/api/memories/[code]/settings.post.ts` | **Show them in the main album**, per person |
| `layers/memories/app/pages/admin/[tenant_slug]/partner/photos.vue` | Photos for the group, in the partner's portal (linked from Trips) |
| `layers/memories/server/utils/memoryRetention.ts` | `runMemoryRetention()` (albums the day after their last: every item through `destroyMemory()`, then keys and reminders) and `runMemoryAnniversary()` (the one note, claimed before it's sent, through `sendPush()`) (a door) |
| `layers/memories/server/utils/zip.ts` | Save everything's zip: stored, one item at a time, parts of 2 GB |
| `layers/memories/server/plugins/memoryJobs.ts` | Nightly 03:57 Accra the job that ends albums (13 months by default); 09:07 the anniversary note |
| `layers/memories/server/api/memories/[code]/key.post.ts` | `POST /api/memories/:code/key`: a key with the group's token, or the cookie again with the key |
| `layers/memories/server/api/memories/[code]/index.get.ts` | `GET /api/memories/:code`: the album; `?since=<stamp>` answers `{ same: true }` |
| `layers/memories/server/api/memories/[code]/items/index.post.ts` | `POST /api/memories/:code/items`: add one (multipart) |
| `layers/memories/server/api/memories/[code]/items/[id].get.ts` | `GET …/items/:id`: the bytes (`?small=1`, `?save=1`, byte ranges), `private, no-store`, `nosniff` |
| `layers/memories/server/api/memories/[code]/act.post.ts` | `POST …/act`: heart, unheart, hide, unhide, remove; allow and take_back (#1101) |
| `layers/memories/server/api/memories/[code]/all.get.ts` | `GET …/all`: Save everything (`?count=1`, `?part=`) |
| `layers/memories/server/api/memories/[code]/remind.post.ts`, `remind.delete.ts` | Remind me on this phone, on and off |
| `layers/memories/server/api/admin/memories/run.post.ts`, `remove.post.ts` | Sys-admin with two-step sign-in: run a nightly job now; remove an item reported for abuse by its address |
| `layers/memories/app/pages/memories/[code].vue` | The wall, at `/g/:code/memories` (`definePageMeta` path) |
| `layers/memories/app/components/Memories*.vue` | `MemoriesAddSheet`, `MemoriesViewer`, `MemoriesRemind`, `MemoriesInvite` (D258): each loaded only when tapped |
| `layers/memories/app/pages/m/[token].vue` | The guest of honour's invite page: their first name, the trip, **Open the album** |
| `layers/memories/app/lib/memoriesMedia.ts`, `memoriesQueue.ts` | On the phone: making an item ready (2048 px JPEG and a 320 px copy, Exif date only, a clip's length and first frame) and the queue (IndexedDB, 3 days). Loaded on Add photos, or when something is waiting |
| `layers/memories/app/composables/useMemories.ts` | The key on the phone and the calls with it |
| `scripts/memories-check.mjs`, `scripts/memories-flow-check.mjs` | The smoke test: the API, and the album in a real browser |

## Who may do what

| | No key | Another album's key | Member | Organiser |
| --- | --- | --- | --- | --- |
| Read the album, its photos and clips, Save everything | 401 | 404 | yes | yes |
| Add (the album's limits: 60 each, 300 an album by default), heart, mark Not in our story | 401 | 404 | yes | yes |
| Put an item back in the story | 401 | 404 | the one who marked it | yes |
| Allow a photo for public use, or take it back (D512) | 401 | 404 | their own | their own |
| Remove an item | 401 | 404 | their own | anyone's (not the photographer's set) |
| Show the photographer's set in the main album, Save the set | 401 | 404 | yes, for themselves | yes, for themselves |
| Invite a surprise's guest of honour (D258) | 401 | 404 | 403 | yes |

The guest of honour, once in, is a member here (never an organiser) and has no link to the group's plan.

A code that doesn't exist, an album not open yet or ended, and a member who left the plan all answer the same 404. Reads take the key from `x-memory-key` or the `senchi_album` cookie; changes only from the header (D241). Host staff and partners have no route to an album (D208). A sys-admin can open one photo whoever added it allowed for public use, in System → Content queue, and nothing else (D512, [94](94-content-queue.md)); an item reported for abuse is removed by its address, never seen.

## Keeping an item

The phone redraws a photo at 2048 px on its long edge as JPEG (quality 0.86) with a 320 px copy (0.78): the pixels only, so the photo's hidden details, where it was taken included, never leave the phone. It reads the Exif date first to place the photo on the trip. A clip is sent as taken; the phone reads its length and draws its first frame as the small copy where it can. The server sniffs both by their bytes (`sniffMemoryType()`), refuses over the album's sizes (by default 10 MB a photo, 40 MB or 30 seconds a clip) (the clip's own header for MP4 and MOV, D242), strips hidden details again (`scrubMemory()`, D243: a photo's Exif, XMP, IPTC and comments; a clip's `udta` and `meta` boxes zeroed in place), and stores `memories/<group id>/<item id>.<ext>` and `….t.jpg` in the private bucket. On Railway the local folder stays refused (D165).

## The photographer's set (#587)

D208's second slice. A partner is the trip's photographer when it supplies a stop whose product has **Delivers photos to the group's album** (`product.delivers_photos`, set on the product's page) on a booking made from a shared plan (`booking.group_plan_id`) that is confirmed or later, the stop not declined or cancelled. From the trip's first day until the album ends, the partner's owners and admins add photos and clips from **Photos for the group** (made ready on their device as a guest's are, and checked and stripped on the server the same way). They are stored as the album's items with `shelf = 'partner'` and `supplier_organization_id`, under a keyless album member for the partner (`partner_organization_id`), up to the album's set limit (200 by default) a trip, apart from the group's (300). The album shows them under **From your photographer** with the partner's name; **Save the set** is `GET …/all?shelf=partner`; **Show them in the main album** sets `show_partner_in_main` for that person. Nobody in the group removes them (`mayDestroy()`); the partner takes back its own (`DELETE …/photo-sets/:line/items/:id`, audited `memory_taken_back_by_photographer` with the user). The partner sees only its own items, never the group's photos, names, numbers or the plan's code; a sys-admin who isn't one of its people is refused. The 13-month job destroys them with the rest. Checked by `scripts/memories-partner-check.mjs` and `scripts/api-cross-tenant.mjs`.

## The jobs

- **03:57 Accra, `memories.retention`:** every album whose trip ended longer ago than its months (13 by default, those in force when the plan was shared, D282) (`memoryKeptUntil()`, the day after): each item through `destroyMemory()`, then its people, keys and reminders. The plan stays. An item whose store refuses is left for the next night.
- **09:07 Accra, `memories.anniversary`:** each phone that asked, of a member still in the plan, on the first anniversary of the trip's last day (or a day late): claimed, then `sendPush()`; held outside live mode unless the member's number was allowlisted when they asked (D242).

## The numbers

Estimate of D208, from the Supabase prices in D165 (checked 16 December 2026): about 270 MB a typical trip, about 1.1 GB a big one, so about US$0.08 and US$0.31 for 13 months, nothing until Pro's 100 GB fills. Egress is not counted: check it before launch. The site's cash costs come from 82Brands profit, never the Senchi build money, and no figure in the build tracker or Money OS changes.

## Checks

- `tests/unit/memories/memories.test.ts`: types by bytes, a clip's length, when an album is open, stops, taken times, credits, the wall, the zip (read back by `unzip`), the anniversary's day and words, who may remove.
- `tests/unit/platform/one-way-doors.test.ts`: only `destroyMemory()` deletes an item (both copies first); every album route starts with `requireAlbum()` and changes need the header; nothing outside the album reads items; the anniversary goes through `sendPush()`.
- `scripts/memories-check.mjs` (smoke): 401 and the same 404 for a stranger, another group and no such code; before the first day; the cookie's flags and paths, and the cookie alone never changing anything; adding, retries, a renamed text file, a long clip by its header, 40 MB, the limits; the bytes, ranges, Save; hearts, Not in our story, removing (both copies gone, audited with ids); Save everything read back; leaving the plan; the reminder kept allowlisted or not, held or tried, never twice; the album after 60 days with "a friend"; nothing destroyed while its 13 months aren't over, everything for a trip two days earlier; no phone, key or push address in the log. The guest of honour (D258): only an organiser of a surprise makes an invite, a new one ends the unused one, reading it spends nothing, a tap spends it once, a second tap and a made-up one answer the same 404, an ended one too; in the album they add, are credited by the surprise's name and can't remove others' or invite; turned off, they keep it as "a friend"; audited without the link. Leaves an album with photos for axe and Lighthouse (`.memories-page`, `.memories-key`).
- `scripts/memories-flow-check.mjs` (smoke, Chrome): the key from the group's token; two inputs, one with `capture`, and no `getUserMedia`; a 3000 × 2000 photo with a GPS position stored at 2048 px with no Exif, at its stop; a pretend photo refused; no signal, then once; heart, Remove asks first, Keep it; removed while open; a stranger's view.
- axe and Lighthouse open the kept album with its cookie (`ALBUM_KEY` in `scripts/axe-check.mjs` and `lighthouserc.cjs`).

## Open for Josh

- The clip limits (30 seconds, 40 MB by default) were a first guess to test with real phone clips; they are settings now (#662, D276).
- The 13 months is a proposal for the accountant and the Data Protection Commission registration (#107) to confirm, as D134's 24 months is.
- Whether the album also serves a booking that was not planned as a group. Phase 1 covers group plans only.
- On iPhone the Home Screen app keeps its own storage: a member opens the group's link there and joins again with the same number, and that phone gets its own key (D243).

## Limits as settings (#662, D276)

An album's limits are `rules.memories` (System → Groups and split payment): one person may add (60), an album holds (300), a photographer's set holds (200), a clip's length (30 seconds), a photo and a clip as sent (10 and 40 MB), the guest of honour's invite (7 days). `albumRules()` (`memoryData.ts`) gives an album's: the ones it kept with its first item (`group_plan.memory_rules`, migration 0081, written in the add's transaction under the album's lock, read again there so two first adds agree), else the defaults for an album that had items before, else System's now for an empty one (an album emptied of everything it had before follows System's again). `addItem()`, `checkItem()`, both add routes' size check before reading the body, the invite route and `albumView()` (`limits`) use it; the phone checks a clip with the album's `limits` before sending; refusals come from `limitWords()`.
