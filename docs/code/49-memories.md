# 49 Memories: a group trip's private album (#133, D208 to D211)

The album is the group's photos and clips from one trip, private to the people on it, kept 13 months and then deleted for good. The story (Phase 2) turns it into a short film the group can share. **Status: concept screens and decisions only.** Josh picks direction A (the day, stop by stop) or B (the wall) on the "Memories (#133)" row of the v2 guest concepts canvas, and the album is built after that. Rules are in D208 to D211; the doors in `docs/code/35-one-way-doors.md`; tests in `docs/test-plans/memories.md`.

## What the guest does

| Step | Screen on the canvas | Rule |
| --- | --- | --- |
| Opens **Memories** from the group page | A or B | A plain link, no script. Only people with the album's key see anything (D208, D210) |
| Adds | Add to the album | Two buttons that open the phone's own picker or camera. The site never asks for the camera (D209) |
| Views, hearts, saves, marks **Not in our story**, removes | One photo, and removing it | Remove: the adder or an organiser; it deletes both stored copies for good (D210) |
| Opens the photographer's set | The photographer's set | Its own shelf; guests save it, only the photographer removes (D208) |
| Makes the story (Phase 2) | Our story | Private to the group first; each person can leave their items out (D211) |
| Makes a public link (Phase 2) | Making a public link | A one-way door: confirm, version, SMS code, 24 hours, 90 days (D211) |
| A year later | A year later | A phone reminder only, to people who asked; **Save everything** until day 13 months (D210, D211) |

## Plan for the build (not built)

- **Layer** `layers/memories` (added to `extends` in `nuxt.config.ts`, before `layers/auth`), on the groups layer's plan and members (`docs/code/44-groups.md`).
- **Tables** (migration adds only, D29; RLS on, no policy, and each in `scripts/rls-cross-tenant.mjs` if it gets an `organization_id`, which it does not: it belongs to a group, like `group_plan`):
  - `memory_item`: id, group id, member id, `kind` (photo, clip), `shelf` (group, partner), optional supplier organisation (the photographer), stop slug, `taken_at`, size, type, object key and small-copy key, `hidden_from_story`, `hidden_by` (member id), created and removed times. Items are deleted only by `destroyMemory()`.
  - `memory_member`: id, group id, album key hash (unique), role (copied from the group at issue), created. No name or number.
  - `memory_heart`: item and member, once each.
  - Phase 2: `story`, `story_link` (token hash, opens at, ends at, made by, the version shown), `story_hold` (the 24 hours).
- **Routes** (`/api/memories/:code/…`, each authorised on the server with the album key first, D27; signed-out, wrong-key and other-group checks in the smoke test and `memories-check.mjs`): the album (a `?since=` poll like the group page), add an item, an item's bytes and small copy (`private, no-store`, `nosniff`, through the server only, D165), heart, hide from story, remove, save everything, and the album key. Phase 2: story, share with the group, preview, publish, switch off.
- **Storage:** the files layer's provider and `sniffFileType()`; keys `memories/<group id>/<id>.<ext>` and `….t.jpg`; on Railway the local provider stays refused (D165).
- **Jobs:** nightly 03:57 Accra, `memories.retention` destroys albums 13 months after the trip's last day (`memoryKeptUntil()` in `layers/booking/shared/utils/retention.ts`); nightly the anniversary reminder through `sendPush()`; Phase 2, the hold that opens a link after 24 hours.
- **Weight:** the album page is a guest page: server-rendered thumbnails, the viewer, adding sheet and story maker `Lazy…` and opened on a tap (D209); `guest-weight.test.ts` gains the memories components; Lighthouse and axe in the smoke test with photos in the data.
- **Privacy:** the notice's **Memories** section and `MEMORY_RETENTION_MONTHS` (D210) already say what the album will do. A change to either is a pull request with the notice's new version (D133).

## The numbers

Estimate of D208, from the Supabase prices in D165 (checked 16 December 2026): about 270 MB a typical trip, about 1.1 GB a big one, so about US$0.08 and US$0.31 for 13 months, nothing until Pro's 100 GB fills. Egress is not counted: check it before launch. The site's cash costs come from 82Brands profit, never the Senchi build money, and no figure in the build tracker or Money OS changes.

## Open for Josh

- Which direction, A or B (the recommendation is A, with B's "tap a face" and "Best of" added).
- The clip limits (30 seconds, 40 MB) are a first guess to test with real phone clips.
- The 13 months is a proposal for the accountant and the Data Protection Commission registration (#107) to confirm, as D134's 24 months is.
- Whether the album also serves a booking that was not planned as a group. Phase 1 covers group plans only.
