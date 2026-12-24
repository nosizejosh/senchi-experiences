# 56 Treasure trails, clips and Look around (#128, #129, #137, D306 to D308)

A treasure trail pins stories, viewpoints and offers to real places on a walk or a boat trip. A guest finds them through the camera, or from a ring without one, and can share a short clip. Look around lets a guest turn round inside a venue's photo before booking. Design: the "AR treasure trail, share the clip, look around first" row of the v2 guest concepts canvas (A, the camera, with B, the ring, inside it).

## Files

| File | What it does |
| --- | --- |
| `server/database/schema/catalogue.ts` | `trail` (one per product: `draft`, `live`, `version`, who published it and when) and `product.scenes`. Migration `0098_treasure_trail.sql`; RLS: the host's and the supplier's members read, only the server writes |
| `layers/trails/shared/utils/trail.ts` | What a trail holds, `cleanTrail()` (the editor and server's check), `trailBlockers()` (what stops publishing), `sameTrail()` |
| `layers/trails/shared/utils/trailRules.ts` | System → Planner, Treasure trails (`rules.trails`); `phoneRules()` goes with the trail |
| `layers/trails/server/utils/trailData.ts` | The editor's view, saving a draft, publishing, the partner's list, what a guest gets, who may preview |
| `layers/trails/server/api/` | `GET /api/trails/:slug` (public); `GET`, `PUT /api/host/:slug/trails/:id` and `POST …/publish`; `GET /api/partner/:slug/trails`, `GET`, `PUT …/trails/:id`. `:id` is the product's |
| `layers/trails/app/pages/trail/[slug].vue` | The trail's page, drawn on the server. Loads the view on Start looking |
| `layers/trails/app/components/TrailView.vue` | The view: asking, the camera, the covers, the ring, a story, Record |
| `layers/trails/app/components/TrailClip.vue` | The clip: watch, share, album, save |
| `layers/trails/app/lib/trailView.ts` | The geometry, pure: distance, bearing, where a pin sits, walking, water, practice |
| `layers/trails/app/lib/trailSensors.ts` | The only file that touches the camera, place and compass |
| `layers/trails/app/lib/trailRecorder.ts` | Draws and records the clip (`MediaRecorder` on a canvas) |
| `layers/trails/app/lib/trailKept.ts` | What was found, and Keep it for the walk |
| `layers/trails/app/components/admin/AdminTrailEditor.vue` | The editor, for the host's and the partner's pages |
| `layers/catalogue/shared/utils/scenes.ts` | `cleanScenes()`, and what to call each kind of photo |
| `layers/catalogue/app/components/LookAround.vue`, `LookAroundViewer.vue`, `layers/catalogue/app/lib/lookGl.ts` | The cards, the viewer, and its WebGL (one shader, also drawn for each eye of a headset) |

## Where a pin goes

`trailNow()` takes the phone's last places, its heading and the trail, and says what is in sight, what is here, what is next and whether the view must close. `pinsOn()` turns a bearing and the phone's tilt into a place on the screen. `acrossOf()` works out how much of the camera the screen shows, taking the camera as seeing 65° along its long side. Under trees a phone is often 10 to 20 metres out and its compass 10 to 15 degrees, so a pin says "look this way".

**The compass.** Android gives angles from north (`deviceorientationabsolute`). An iPhone gives angles from wherever it started, plus a compass reading of its top edge: `compassMatch()` ties that reading to the top edge's own heading (−alpha, however the phone leans), and `watchAim()` keeps the tie once the phone is upright. An iPhone asks for motion only straight from a tap, so `askMotion()` runs first in Allow's own code.

**Walking** uses the phone's own speed, or how far it moved over the longest stretch of 2 to 10 seconds it has, less half of what the places could be wrong by. **Near water** is the setting plus the place's accuracy. **No place** (none, over 20 seconds old, or vaguer than 60 metres) closes the camera too, so the water rule never fails open; the phone is asked again every 5 seconds, as some say nothing while they stand still. Near water and with no place the camera's tracks are stopped; while walking they are only blanked, so the picture comes straight back.

## Drafts and publishing

`draft` is what the host or partner is writing; `live` is the copy guests get, written only by `publishTrail()`. Each save and publish names the version it read; another save in between is a 409. Publishing needs no blockers and `walked: true`, and is audited. `?preview=1` shows the draft to sys-admins and to the host's and partner's own people.

## With no signal

**Keep it for the walk** puts the page and every build file it used straight into the site's offline stores (the page in `senchi-trails`, which lasts 60 days, not the 7 of other pages), so it works even on the first page a guest ever opened. The site's worker keeps Unsplash photos, from the second page on; the button says when it has them. Recordings, and photos from other hosts, need a signal: the words are always there. Extend the photo rule in `pwa-options.ts` when real photos come (#50).

## Photos for Look around

A 360 photo is equirectangular: twice as wide as it is high. A panorama counts as half way round; a wide photo as 100 degrees. The photo's host must send `Access-Control-Allow-Origin`, or the browser won't let WebGL read it and the flat photo shows. Photos over 4096 pixels are drawn down on the phone.

## The site visit (Akwamu Gorge)

Before a real trail is published. Get a quote first; it is paid from 82Brands profit.

1. **Permission in writing** from the guides and the Akwamu Traditional Council, for the stories and the places. Ask which places and stories aren't for guests.
2. **Walk it with the guide.** At each spot stand still for a minute, then **Use where I'm standing** in the editor. It says how good the reading is; aim for 20 metres or better.
3. **Mark every spot by water** and note every edge. Move any treasure that makes someone step back to see it.
4. **Write each story in the guide's words**, checked for truth with the community. Say who told it.
5. **Walk it again with the draft** (Try the saved draft on a phone), on an iPhone and an Android phone. Write down how far out each pin was, what opened late, and the battery at the start and end.
6. Only then tick **Someone has walked it with a phone** and publish.

## Checks

- `tests/unit/trails/trail-view.test.ts`: every distance, turn, cover and pin. `trail.test.ts`: the editor's check, blockers, settings, the seed. `trail-privacy.test.ts`: sensors only after a tap, no sound, nothing sent, no Nuxt UI, the header.
- `tests/unit/catalogue/scenes.test.ts`: places to look around, and the turning.
- `scripts/trail-check.mjs` (smoke): who writes, publishes, previews and reads; conflicts; taken down.
- `scripts/trail-flow-check.mjs` (smoke, Chrome with a pretend camera, place and compass): a walk from the page to a clip, offline, and Look around with a pretend headset. It reads every request for a place or heading.
- **Not checked by a machine:** a real compass, a real camera's angle, an iPhone, a real headset. `docs/test-plans/trails.md` has those.
