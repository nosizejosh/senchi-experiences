# 84 Starter places: PlacesGH's open data, as leads for scouts

Decisions D482 and D483 (#1306, its first part). The files are `base*` in `layers/field/`; the tables are in `server/database/schema/basePlaces.ts`. The manual is [43 Scouts](../manual/43-scouts.md#starter-places), the test plan `docs/test-plans/scouts.md` (A11 to A13, B11).

## What may be done with a row

**Point at it, and show it to a scout.** Nothing else. No row is edited, copied into a prospect, the atlas or a product, shown to a guest, or read by the place service ([79](79-places.md)). `base-places-apart.test.ts` lists the files that may name the tables; adding one needs a decision, and for anything a guest sees, the lawyer's answer first.

## Tables

| Table | What |
| --- | --- |
| `base_place` | Their id, name, kind, pin, town, district, region, how sure they are, source, licence, when we read it, when it went |
| `base_town` | The same for towns and neighbourhoods. Filled, and read by nothing yet |
| `base_read` | Each read and removal: who, when, how many, and why one failed |
| `base_skip` | Their ids of places never to offer again: a business cleared because it asked. Outlives taking the list out |
| `field_prospect.base_place_id` | Their id of the place a prospect was started from. No foreign key: it holds when the list is taken out and read again |

Platform-wide, row-level security on with no policy. **No phone, email or photo of theirs is kept** (D482).

## Files

| File | Does |
| --- | --- |
| `server/utils/baseFetch.ts` | Reads both lists into memory: pages, pace, tries, and when to give up. Writes nothing |
| `server/utils/baseRead.ts` | The only writer: the job, `keepBaseList()` in one transaction, `removeBasePlaces()` |
| `server/utils/basePlaces.ts` | `startersOf()` for a scout, `baseOffice()` for the card |
| `shared/utils/basePlaces.ts` | Their row as ours (`readBasePlace()`), the kinds and groups, `startersFor()`, the credit |
| `shared/utils/baseRules.ts` | The settings, `rules.starter-places` |
| `app/components/BasePlaces.vue`, `ScoutStarters.vue` | The card, and the scouts' list |

## Their API

`https://api.placesgh.dev/v1/places?include_unverified=true&limit=100` and `/v1/localities?limit=100`, each `{ data, next_cursor }`, a null cursor at the end. Their shapes: `apps/api/src/modules/{places,areas}/schemas.ts` in [their repository](https://github.com/albertdugba/placesgh), read at `9141f6a`. No key; 60 requests a minute and 5,000 a day. A whole read is about 360 pages at 50 a minute or less.

`include_unverified` is sent in so many words: their code leaves some rows out without it, and their default has changed before.

## A read

1. The button makes a `base_read` row, `running`, and sends the job `field.base-places`. A unique index allows one at a time. The first of the month's job (03:13) makes its own, only when the setting is on and the last thing that happened was a read, not a removal. When it fails it throws, and the queue tries again an hour later, three times.
2. Both lists are fetched whole. A failure is one of `BASE_READ_FAILURES`, on the row and in the event.
3. In one transaction, under the lock `base_places`: refused when either list is under half of what we hold; rows that differ are written; rows missing from theirs get `gone_at`, but not one we couldn't read this time (`unread`). A row that comes back is itself again.

A deploy in the middle loses the read and changes nothing. One started by hand goes on by itself: in seconds after a clean stop, or in half an hour when the server was killed. The month's is tried again in an hour. A read is stopped when somebody takes the list out.

## A scout's list

`GET /api/scout/:slug/home` has `starters: { tag, list, more }`: rows of the kinds shown, inside the scout's open areas, nearest a middle first, up to the setting. Left out: gone ones, any a prospect points at or `base_skip` names, any that is the same place as one of those or as a prospect (`samePlace()`), and the second of two alike. The phone sends the `tag` it has as `x-starters`, and the same list isn't sent again each minute. One started and sent leaves the kept list at once, by the page or its worker. Sorting by where the phone is happens on the phone.

## What happened

`trace()` writes `base_places.read`, `.read_failed` and `.removed`: counts and our own words, 82Brands' alone.

## Checks

`tests/unit/field/base-places.test.ts`, `base-fetch.test.ts` (pages in their shape, no network), `base-places-apart.test.ts`; `scripts/base-places-check.mjs` (smoke, admin group, with a stand-in on `NUXT_BASE_PLACES_TEST_BASE`); the scout's screens with no signal in `scripts/lib/scout-phone.mjs`; `scripts/rls-cross-tenant.mjs`.
