# Learnings: what tripped us and how we fixed it

Read this before changing auth, the database connection, deployment or payments, and look for the entries on your area in [`learnings/`](learnings/). Each entry gives the symptom you would see, the real cause, the fix, and how it is now caught. Decisions are in `decisions.md`; these are the history and the habits behind them.

- **Find one:** `node scripts/learnings.mjs` lists every entry, newest first; add words to keep those that have them all (`node scripts/learnings.mjs refund split`).
- **Add one** in the same pull request as any fix for a bug that cost more than an hour, or that unit tests did not catch: a new file `docs/learnings/<yyyy-mm-dd>-<short-title>.md`, its first line `## <yyyy-mm-dd> — <title> (#issue)`. Never add to this page or to another entry: two chats writing one file clash (D487; the docs guard fails a new section or table row in either). A fact in an old entry that is no longer true is put right where it is.

## Habits that would have saved most of the time

1. **Reproduce a production problem locally with the production build before changing anything.** On 28 Nov we spent most of a day fixing real but secondary bugs one Railway log at a time. Running `npm run build` and `node .output/server/index.mjs` against a local Postgres showed the actual error in minutes. How to do that is at the end of this file.
2. **Unit tests passing and the build passing prove little about the running server.** The smoke test (`.github/workflows/smoke.yml`, D21) runs the real server against a real database on a pull request labelled `smoke`, on releases and at night (D423). When a bug gets past it, add a check to the smoke test in the same pull request.
3. **Read the library's actual source when behaviour surprises you.** Better-Auth's options changed meaning between versions. `node_modules/better-auth/dist` showed the cause each time; guessing from the docs did not.
4. **Every pull request that adds a file in `supabase/migrations/` needs `npm run db:migrate` against Supabase before it is merged** (D18). Railway deploys on merge, and new code meeting the old schema fails at sign-in. Write migrations so the old code still works with the new schema (add columns, don't rename them), so applying them first is always safe.

5. **Test against a fresh database as well as an upgraded one.** A migration's backfill can make an upgraded database look right while new installs are wrong (D25: the bootstrap's 82Brands organisation joined as "host" on fresh databases only). The smoke test starts from an empty database; locally, create a second database and migrate it from zero.

## How to reproduce a production problem locally

1. Start a Postgres 17 (the sandbox uses `embedded-postgres`; locally, Docker `postgres:17` works). Create the roles the migrations expect: `anon`, `authenticated`, `service_role`.
2. Make a test env file with the same variable names as Railway but local values (never copy real secrets): `NUXT_DATABASE_URL`, `NUXT_BETTER_AUTH_SECRET`, `NUXT_APP_URL=http://localhost:3000`, `NUXT_SUPER_ADMIN_EMAILS`, `NUXT_SUPER_ADMIN_INITIAL_PASSWORD`, `NUXT_PAYSTACK_SECRET_KEY=sk_test_dummy`, `PORT=3000`.
3. `npm run db:migrate`, then `npm run build`, then `NODE_ENV=production node .output/server/index.mjs`.
4. Drive it with `curl`, keeping cookies (`-c`/`-b`): sign in at `/api/auth/sign-in/email` with an `origin` header, then request the pages. Watch the server output for `[unhandled]`.
5. If the build can't download fonts (no internet), temporarily disable the `@nuxt/fonts` providers in `nuxt.config.ts`, and **never commit that change**.
6. The smoke test in `.github/workflows/smoke.yml` is the same procedure as a script; copy from it.

## The planner (#111)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| The free-time sheet offered dinner for a 16:00 gap (#160) | It checked only the gap's length, not the hour | Each option is tried in `layoutDay` first and kept only without a clash | Unit test; found while writing the test plan from the code's real outputs |
| An emptied day still showed "The end of your day 08:45" (#161) | `layoutDay` always added an end row | No rows for no stops | Unit test |
| A 14:00 cruise brought the group home at 22:30 with no word (#162) | No rule for the end of the day | A note on the end row when home in Accra is after 21:00 | Unit test |
| Stays laid out as lunch at 12:00, a day pass as a meal, venue transport as nothing (#164) | Unpublished stops had no kind, so the planner guessed from the name, and "nights with breakfast" matched "breakfast" first | The theme API gives every stop's kind, drafts included; the guess is a fallback, checked in a safer order | Unit test of every occasion's day |
| Romantic weekend: the cruise ran 20:00 to 01:00, after dinner (#165) | The layout followed the stops' stored order (night, dinner, cruise) | Dinner closes the day unless the guest moved it | Same |
| Funeral weekend: transport to the venue would become a 07:00 Accra pick-up (#166) | Any transfer was treated as one from Accra | Only a transfer from Accra shapes the day; other transport sits with the stops | Same |
| A saved plan never priced again once a stop the guest added was unpublished (#168) | The quote engine refuses the whole request for a stop that isn't the occasion's own or published | The refusal names the stops (`data.unavailable`); the planner takes them out, says so, and prices the rest | Smoke test (the 400 names the stop); browser check |
| "Move lunch to three pm" was ignored (#169) | Times were read only as digits; some phones' speech-to-text writes hours as words | One to twelve in words read as an hour with am/pm, o'clock, or after at/to | Unit test |
| The When calendar didn't open on a laptop (#171) | Desktop Chrome opens a date input's picker only from its own icon, and ours is transparent over the field | `showPicker()` on click | Browser check |
| The romantic weekend was priced as one night (#173) | No occasion said how many nights, so the quote used its default of one | `"nights"` in the occasion's seed, a Nights stepper, and the quote asked for them | Smoke test |
| A cruise laid out at 14:30 though its last start is 14:00 | With no start time left, the layout used its own time | The stop says "The last start that day is 14:00; the stops before run past it" | Same |
| Offline, changing the group showed the old total as if for the new group, the bar said "Pricing your day…" forever after an offline reload, and nothing re-priced when the signal came back (#255) | `requote()` kept the last quote when a request failed and had no state for a failed quote; nothing listened for `online` | Clear the quote on failure, an offline state and note, re-quote on `online` | `scripts/offline-check.mjs` in the smoke test (the #31 exit test), which fails on the old code at three points |
| A pick-up booked for 08:15 showed as 09:00 on the trip card and the booking page's The day and Pick-up at (#566, found by `trip-companion-check.mjs` building #132) | `layoutDay` placed every transfer at a layout time (07:00 from Accra, else with the stop before or 09:00) and never read the line's held `start_time`, which the trip card passes as `at`. The live day read the line first, so only the Now card was right | A transfer with `at` sits at it; from Accra the drive and arrival follow it. A plan with nothing held keeps the layout's time | Unit tests in `day-layout.test.ts`; `trip-companion-check.mjs` reads the trip card's pick-up (red first: 09:00 for a 07:08 pick-up) |

The smoke test can't see client-side layout, so planner rules are covered by unit tests and by the test plan Josh runs (one per pull request with something to try). Writing that plan from the code's own outputs for every occasion, rather than by hand for one, is what found these.

## The catalogue

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| A publish or price change took up to 10 minutes to show, even on a fresh page load (#177) | Lists, sitemaps and occasion pages are cached for speed (10 and 5 minutes) | Every back office write clears those caches (`clearPublicCaches`); only direct database edits still wait | Local check: unpublish, then the list at once |
| A weekends-only stay showed as free from Saturday to Monday on the Stays door (#205) | `GET /api/stays` checked availability on the arrival date only | Every night of the stay is checked; the worst night wins | Smoke test (the test chalet is free Saturday for 1 night, not for 2) |
| The studio (sleeps one) said "Full on Sat 12 Dec. Try other dates." to a couple on the Stays door (#210) | Too small and fully booked were one state: the quote engine needs two of a one-unit stay, so it's full on every date | `GET /api/stays` says `tooSmall` when all a stay's rooms together sleep fewer than the group, and the card says "Sleeps one, so it can't take 2 of you." | Smoke test (the studio for 2 is too small, F2 isn't); found writing test plan R from the code's outputs |
| Booking the same trip again after its hold ran out gave back the expired booking (#958) | The phone sends the key it kept for the same trip, and nothing asked whether that key's booking still stood | A key whose booking has ended is replaced and sent once more (D396) | `booking-check.mjs` books in the Book sheet, lets the real sweep expire it, and books the same again |
| The same schedule rule could be added twice (#178) | No check on existing rules | One rule per weekday for overlapping dates, refused with the reason in the form and by the API | Unit test; smoke test (a repeat gets 409) |
| "Run by Senchi Retreat" on a stay page linked to /partners/senchi, a 404 (#750) | Every product linked its supplier, and a host that runs its own product is the supplier but has no partner page. The same address was in the sitemap, llms.txt, JSON-LD and the public API | `ownProduct` (supplier is the seller) on every public payload; those names aren't links, and machine-readable addresses point at the site | `own-product-link.test.ts`; smoke lines that no page, sitemap or API answer names `/partners/senchi` |

## Guest pages

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| After publishing, `lake-day-out`'s page still showed the old words (smoke on #504) | The page became a cached function (#493); a function's cache key is stored as given (`lake-day-out.json`) while a handler's has `\W` stripped (`lakedayout`), and the clear looked for the stripped form. A local check on `graduation` (no hyphen) passed | The clear matches the function's key as given (D174); `clearPublicCaches()` does it since #906 | The smoke test's "the cache was cleared" line; test cache clearing on a slug with a hyphen |
| A guest component named `ProductQuestions` skipped the Nuxt UI checks (#393) | `guest-weight.test.ts` knew back-office components by name prefix | Also fail when a skipped component is used by a guest file | `guest-weight.test.ts` "skips no component a guest file uses" |
| A local Lighthouse run passed without testing the changed product pages (#386) | `lighthouserc.cjs` adds a stay and an experience only through `LHCI_EXTRA`, which only the smoke test sets | Name them locally (`docs/code/30-quality-gates.md`) | Smoke test (sets `LHCI_EXTRA`) |
| Near you's first card touched the screen edge on phones and laptops (#180) | `snap-start` aligns cards to the scroll area's edge, ignoring its padding | Scroll padding equal to the side padding (`scroll-px-4`) | Browser check of the card's left edge against its heading |
| The planner's timeline dots sat about 1 px right of the sky bar in the app and 6 px right on the canvas boards (#224) | The dots were placed with a fixed left offset, guessed separately from the bar's position and width | One pair of variables (`--sky-x`, `--sky-w`) places both; each dot is centred with `translateX(-50%)` | Browser check measuring each dot's centre against the bar's (0 px at phone and laptop); the smoke test can't see layout |
| Near you showed the browser's grey horizontal scrollbar, and only about three cards across on a laptop (#225) | A plain overflow row with fixed 16 rem cards | `CardRail`: no browser scrollbar, four across from 1024 px, swipe with snap on phones, arrows on mouse devices and dots | Browser check of card widths, scrollbar height (0) and arrows at phone and laptop |
| "Tell me in your own words" sent guests from an occasion page back home (#183) | The box lived inside the home page | One `TellMe` component, opened in place wherever it's used | Smoke test (no `/#tell-me` link on occasion pages) |
| A stay's page said "Here's your trip: f3, a flat for two" (#232) | The planner lowercased the first letter of every name to read mid-sentence, which breaks unit codes | `midSentence()` lowercases only a plain first word ("Island cruise"), never one with a digit or more capitals | Unit test (`tests/unit/catalogue/midSentence.test.ts`); found walking the new stay page before the test plan |
| The first build with `@vite-pwa/nuxt` failed: "Cannot add property path, object is not extensible" (#33) | The module loads `pwa.config.ts` from the project root by itself, and ours exported named options | The options live in `pwa-options.ts` | The build in CI; the file name is noted at the top of `pwa-options.ts` |
| `selfDestroying: true` built a normal service worker with no warning (#33) | `@vite-pwa/nuxt` v2 dropped the option | Our own kill switch: `pwa.disable` plus `server/sw-self-destroy.ts` at `/sw.js` | Browser check in a persistent profile (one registration before, none after); the smoke test checks the normal `/sw.js` |
| Lighthouse scored the home page 56 on a phone; every guest page lacked `<html lang>` (#115) | The server compressed nothing (Nitro doesn't by default, and CI measures the server directly), 46 small scripts loaded on the first page, and i18n's locale never reached `<html>` | Precompressed build files, a page-compression Nitro plugin, chunks under 20 KB merged, `lang` set in `app/app.vue` | The Lighthouse and axe gates and a compression check in the smoke test (`docs/code/30-quality-gates.md`) |
| Guest pages scored 84–90 with compression on; first paint stayed at 2.6 s (#239) | Lighthouse's phone model counts every high-priority request before first paint, and Nuxt preloaded about 20 scripts; each extra language also tripled the routes built at start-up | No preload hints on guest pages, auth client and i18n compiler out of the guest bundle, English only, smaller CSS | The Lighthouse gate at 90 (median of three runs) in the smoke test |
| A heart on the Near you row did nothing when tapped straight after scrolling to it (#239, caught by the saved-lists walk) | `hydrate-on-visible` doesn't replay a tap made before hydration | The rail hydrates normally; only forms use `hydrate-on-interaction`, which replays the tap | `docs/code/30-quality-gates.md` lists the pitfall |
| Guest pages scored 90–96 in this sandbox but 86–89 in CI (#239) | The sandbox built without web fonts (Google Fonts unreachable), so it never downloaded them; CI did, and the font files sat on the first paint's path | Fonts now come from @fontsource npm packages (the `npm` provider), so every build has them with no network: upright faces, Latin subsets only. A stale `null` in `node_modules/.cache/nuxt/fonts` after a failed resolve makes the next build fail the same way; delete that folder | Local measurements now match CI; the Lighthouse gate |
| #242 failed the performance bar on three guest pages although it changed no guest code (#243) | The pages sat at 88–91 in CI, so ordinary run-to-run variation decided the result; the first script carried Nuxt UI's shell (138 KB compressed) and every page loaded the back office's 190 KB stylesheet. The Stays door also shifted 0.12 when its cards arrived, hidden in CI by timing | Guest pages render without `<UApp>` and Nuxt UI's CSS (`BackofficeShell`, `backoffice.css`), their own toast, and placeholders on the Stays door: 93–97 locally, no shift | Smoke test (guest pages don't link the back-office stylesheet; sign-in does); unit test `guest-weight.test.ts`; Lighthouse on every pull request |
| #242 failed again on `/business-trip` (89) with no guest change (#248) | GitHub's runners differ in speed: the same build scored 95–98 on a runner with a machine benchmark of about 3,400 and 89–96 on one of about 2,200. Pages had headroom only on the fast ones. The log now prints each page's numbers and the runner's benchmark (`scripts/lhci-summary.mjs`) | Inline only the font faces English text needs (78 rules to 26), and draw occasion and product pages' reading sections without hydrating them | The smoke test counts inlined font faces (at most 30, no Cyrillic) and checks the reading sections are server-rendered; Lighthouse on every pull request |
| #250 and #251 failed the performance bar on four guest pages (87–89) (#252) | Two things before the first paint: the main stylesheet was its own request, and Chrome's preload scanner fetched every `<link rel="stylesheet" disabled>` marker Nuxt leaves for component styles it has inlined (the `disabled` attribute doesn't stop the scanner; `media="not all"` does) | `server/plugins/guest-styles.ts` puts linked stylesheets in the page and adds `media="not all"` to the markers | Smoke test (no fetchable stylesheet on guest pages) |
| On the Stays door, **Pick a date** only revealed a date field: the guest had to tap again (on a laptop, the small calendar icon) to see a calendar. The stay page's booking box had the same field (#257, found by Josh) | A date field opens its calendar only from the icon on laptops, and a field that has just appeared needs its own tap. The planner had fixed this for itself (#171) but not in a shared helper | `openDatePicker()` (`layers/catalogue/app/utils/datePicker.ts`) calls `showPicker()` from the tap, falling back to focus. The Stays door calls it on the same tap that reveals the field, and every guest date field calls it on click | `scripts/flow-check.mjs` in the smoke test |
| On a laptop, **Pick a date** opened the calendar in the window's top-left corner, away from the field; phones were fine (#292, found by Josh) | #257 called `showPicker()` straight after Vue added the field. Chrome places its calendar from where the field was last painted, and a field added in the same frame hasn't been painted yet. Phones show a full-screen calendar, so position never showed there. Not a missing box: the field already had its size when called | `openDatePickerWhenShown()` waits two frames before `showPicker()`; the tap still counts | `scripts/flow-check.mjs` marks date fields once a frame has drawn them and fails if a calendar opens on one that hasn't been drawn (checked: fails on the old code) |
| With `@nuxtjs/i18n` replaced by `@intlify/unplugin-vue-i18n` (D58), every back-office page returned 500: `Cannot find module '.output/server/vue-i18n/dist/vue-i18n.runtime.mjs'` | The plugin points `vue-i18n` at its runtime-only file. The server build left that as an import from `node_modules`, written as a path relative to `.output/server`, and Nitro didn't copy the file | `build.transpile: ['vue-i18n', '@intlify/core-base', '@intlify/shared']` bundles it into the server build | Smoke test (every back-office page, `/signin` text rendered on the server) |
| On slow 3G, tapping a tab or Pay on the trip hub in the first four seconds did nothing (#52) | The page's heading shows in under a second, but its script takes about 4.6 s to arrive and wake the buttons; a tap before that is lost | Tabs are links (`#panel-…`) that show their panel by themselves (`:target`) until the script takes over; Pay, Plan it with your group and Add to my calendar are disabled until it arrives | `scripts/offline-check.mjs` on slow 3G (in the smoke test) |
| A request's booking page wasn't there with no signal (#52) | The Book sheet moved to it inside the app, so the app's worker never saw a page load to keep | The Book sheet opens the trip hub with a full page load (`window.location.assign`) | `scripts/offline-check.mjs` (the hub opens with no signal) |
| The postcard didn't grow into its page: Chrome changed page with no transition, though `app.viewTransition: true` was set (#113, found before merging) | In Nuxt 4.7, `app.viewTransition` only says what the transition does; the client plugin that starts it is added only when `experimental.viewTransition` is on | `experimental.viewTransition` is set in `nuxt.config.ts`; `shell-switch.global.ts` turns transitions on between guest pages | `scripts/flow-check.mjs` checks that tapping a postcard starts one transition and that it ran |
| A first visit to any guest page set a year-long `senchi_prefs` cookie before the guest chose anything, against D59 (#113, found by the fresh review) | `useCookie` with a `default` writes the default back on the server | Read the cookie once with `readonly`, write it only when a switch is flipped | `scripts/flow-check.mjs`: a first visit sets no Data and motion cookie |
| A clip put under `public/media/` after the build answered with a redirect to the sign-in page, not the file (#113, found before merging) | Nitro serves only the public files that were there at build time; any other path goes to the app | Media files go in `public/media/<photoSet>/` in the same pull request as the seed that names them (`docs/code/37-motion-and-media.md`) | `cleanThemeMedia` only accepts `/media/` paths or https links; the docs say where the files go |
| The trip hub's tab words sat at the top of their pill on phones (#382, found in #358's screenshots) | The tabs became links in #52 so an early tap works; a button centres its content and a link doesn't, so `min-height` left the words at the top | `.tab` centres its content with flex | `scripts/flow-check.mjs` measures each tab's words against its pill (red first: off by 12 px) |
| A page cached for offline would have broken the worker's install: `/offline.html` was precached as `/offline`, which answers 404 (#235, found with the first production build) | `@vite-pwa/nuxt`'s manifest transform strips `.html` from every precached URL, for prerendered pages. Nothing in `pwa-options.ts` shows it; only `.output/public/sw.js` does | The file is `offline.htm`; the fallback URL names it | `pwa-options.test.ts` fails an `.html` fallback; `offline-check.mjs` fails with no worker control if the install breaks. Check the `url:` entries in `.output/public/sw.js` after adding a precached file |
| `pb-44` on the album, `scroll-mt-4` and `leading-[1.15]` in guest help did nothing (#722) | `main.css` uses `source(none)` and names each folder; the memories, manual and trails layers' guest pages were never named | All are named. A new layer with a guest page adds its `@source` | `tests/unit/guest/guest-styles.test.ts` (red first: manual, memories, trails) |
| An experience page with five uploaded photos scored 82 for performance while the speed gate was green (#744) | The gate blocks Unsplash, so no page's photos were ever measured; the swipe strip fetched every slide beside the cover, since the browser counts them as nearly in view | The slides after the first wait for the page to load or a touch; both layouts ask for the same cover file | Lighthouse on a page `scripts/photo-page-fixture.mjs` gives uploads to; `partner-photos-days-check.mjs` (only the cover before load) |

## The back office

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| A change of "+625%" on Home's cards ran over the next card, on a phone and a laptop (#940) | The badge couldn't wrap, and nothing looks for text past its own card unless the card clips it | The badge goes under the amount when there isn't room (`HomeStatValue.vue`) | `backoffice-check.mjs` puts large amounts in both Homes and measures every card at 1280 and 390 px |
| The bookings list showed GH₵0 paid on a booking whose deposit had been paid; the booking's own page was right (#45, found before opening the pull request) | The paid sum was a subquery written in Drizzle's `sql` with `${booking.id}`. Drizzle prints that as a bare `"id"`, so inside `from payment p` it meant the payment's own id and matched nothing | Spell the outer column out: `"booking"."id"` | `scripts/back-office-check.mjs` (the list shows paid against the total; it failed on the old code) |
| A partner's page in Catalogue showed "Something went wrong" while the server answered 200 (#512, found building #136) | Nuxt UI's Select (Reka) throws while hydrating on an item whose value is an empty string; the payout method's "Not set" was `value: ''`. Server rendering doesn't draw the list, so page fetches passed | "Not set" is `'none'`, sent as null. Never give a select item an empty value; use a word and map it | `scripts/backoffice-check.mjs` opens Senchi's partner pages in a browser and fails on that title |
| Occasion pages kept their old tickets for up to 5 minutes after a product changed (#520, found by `trust-check.mjs` in #517's smoke run) | #504 made the occasion page a cached function, so its keys moved to `cache:nitro:functions:theme-by-slug`; `clearPublicCaches()` still cleared `cache:nitro:handlers:…` only. Nothing failed: swr served the old page | Both prefixes are cleared. When a cached handler becomes a cached function (or is renamed), change `PREFIXES` in `publicCache.ts` in the same pull request | `scripts/trust-check.mjs` caches the occasion page first, then checks the ticket right after publishing |
| llms-check failed on a product mcp-check had just deleted: `test-mcp-stop-…: 7 questions, the same as its page (page has 0)`; it passed when nothing had filled the cache in between (#521, #517's smoke run) | `mcp-check.mjs` deleted its test product with SQL, which doesn't clear the guest caches (the published records are cached 10 minutes), so `llms-full.txt` still listed a product whose page was gone | `scripts/lib/public-cache.mjs` `unpublishThenClear()`: mcp-check unpublishes its product through the API (which clears the caches) before the SQL delete. Any check that makes a product with SQL and runs before other checks uses it too | Reproduced locally on the production build: the old mcp-check, then `llms-check.mjs`, failed; the fixed one passes |
| A logo chosen in Settings showed to whoever chose it and nobody else (#751) | The starter saved `URL.createObjectURL(file)`, a `blob:` address that lives only in that browser tab; no file was ever sent | Upload the file and save the address the server gives; the update route refuses a new `blob:` or `data:` address | `org-logo.test.ts` and `scripts/org-logo-check.mjs` (reload, and someone signed out reads it) |
| Closing a date told the host "Nobody had booked" when a group's paid quote was on it (#745, found by the fresh review) | What was booked was read from `slot.booked`; a paid quote takes no places except for nights | Read what is booked from `booking_line`, never from the slots; filter by date before any limit | `partner-photos-days-check.mjs` |
| A departure more than 120 days ahead stayed on sale after its times changed (#745, found by the fresh review) | Slots are made and compared 120 days ahead, but a booking further on makes its own | `syncSlots()` also brings the slots past that day into step, adding none | `partner-photos-days-check.mjs` |

## Scouts (#1102, #1103)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| A scout read the whole team, emails included, by writing the organisation's id in capitals (found by the fresh review) | The gate compared ids as text; Better-Auth asks Postgres, which reads capitals, braces and missing dashes as the same uuid | An id not written as we write them is refused | `scout-check.mjs` |
| One phone sending ten prospects at once held the site up for 10 seconds and lost most of them (found by the fresh review) | The settings were read inside the transaction. With a cold cache that takes a second connection, and the others, waiting for the scout's lock, held all five | Read settings before a transaction opens | `scout-check.mjs` holds the first one up |
| A business just sent vanished from the scout's list when the signal went again (#1103, seen as one flaky run) | It left the phone's queue when the server took it, and joined the list only with the next full refresh, which never came | The server's answer takes its place in the kept list in the same step as it leaves the queue | `scout-phone.mjs` drops the refresh right after a send |
| A pack sent and then taken back ended up sent (#1103, found by the fresh review) | A part of it was held up, so sending it was skipped, and taking it back went ahead | What is skipped holds up what comes after it (`inOrder()`) | `phone-queue.test.ts`, on the page's and the worker's copy |
| "Keep what's there" also threw away the days saved beside the number that clashed (#1103, found by the fresh review) | The whole change was dropped, not the answer that clashed | Only the answers that clashed are dropped (`withoutClash()`) | `scout-phone.mjs`, `phone-queue.test.ts` |
| A form left open wrote over a change made behind it (#1103, found by the fresh review) | It named what was on the server when it was saved, not when it was opened | A form keeps what it was filled from | `scout-phone.mjs` |

## The Test Lab and the in-app manual

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| The guest booking plan's CSV couldn't be loaded into System → Test Lab: "test number \"0\" should start with its section, like 01" (#350) | The parser wanted a section letter or 0 followed by 1–3 digits, but the plans number section 0's set-up test as just 0, and no check read the CSVs in `docs/test-plans/` | Section 0's test may be numbered 0 | Unit test: every CSV in `docs/test-plans/` loads (`tests/unit/testlab/plan-csv.test.ts`) |
| What's new rendered an empty panel; the page still answered 200 and showed its title (#333, found before merging) | A component in `components/manual/WhatsNewView.vue` is registered as `ManualWhatsNewView` (Nuxt adds the folder name unless the file name starts with it), so `<WhatsNewView>` stayed an unknown tag | The pages use `<ManualWhatsNewView />` | Smoke test looks for the notes' text in the page and for no leftover `<ManualWhatsNewView` / `<ManualView` tag, not just a 200 |
| Picking a Help search result on another page opened that page at the top; the address had `#cancelling` but the section was 7,000 px down (#667) | The router's own scroll ran before the new page (a `ManualView` keyed by its slug) had drawn its sections, so there was nothing to scroll to; loading the address directly worked, so nobody saw it | `ManualView` scrolls to the hash once mounted and when the hash changes | `scripts/backoffice-check.mjs` (search, pick, the section within 400 px of the top) |
| **Link Google** on Your profile left people on the guest home page, linked or refused, with no message (#697, found by #367's check) | The button sent no `callbackURL` or `errorCallbackURL`, so Better-Auth fell back to the site's address; the smoke test ran without Google, so nothing pressed the button | Both are the profile page, which says linked, or which address to choose | `scripts/google-link-check.mjs` presses the button in Chrome with a stand-in Google |
| The signature moments' pieces sat still on the pass in the production build, though right in the source (#360, found on its screenshots before opening the pull request) | The build's CSS minifier turns an `animation` shorthand with no name (`1700ms ease-in-out both`) into `animation: none`, losing the time a later `animation-name` relies on; the first check only counted the pieces | Write `animation-duration` and the rest out in full | `scripts/signature-check.mjs` holds each moment at three times: every piece moves, is seen, ends unseen |
| Less motion blanked the trip page when a booking was first seen confirmed (#727, live since #113), and nearly every occasion page too (#360, found by `flow-check.mjs` before opening the pull request) | In a scoped style, `:global(html[data-less-motion]) .water` compiles to `html[data-less-motion]` alone: `:global()` drops what follows it, so `display: none` hid the page. The new check passed, as nothing played on a hidden page | Put the whole selector inside: `:global(html[data-less-motion] .water)` | `scripts/signature-check.mjs` also asks for the page itself; a unit test refuses a `:global(…)` followed by more |

## Business rules as settings (#650)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| The Book sheet offered to hold and pay for a group the server takes as a request (#702, found building #674) | The page worked the rule out again from the prices (`totalPesewas != null`) and never learned the group size half of it, which only the server knew | The quote answers with the server's own decision (`hostPrices`) and the number, and the page reads that | `scripts/host-booking-rules-check.mjs` opens the sheet on both sides of the number |
| The rule cards' review said "current.applies" (#703) | A quoted name inside a bound attribute is text, not the value; every group so far that anyone opened had its own line | The value is bound, and a host's card is sent it too | `tests/unit/platform/rule-settings.test.ts` |
| Migration 0081 copies Ask Help's stored settings to `rules.ask_help`, but CI's empty database copied nothing, and the unit test hand-wrote the copied result (#670, found by the fresh review) | A data migration only runs on staging and production's data; CI never has that data | `ask-help-check.mjs` runs 0081's SQL in a rolled-back transaction on a stored value and its history | `tests/unit/schema/data-migrations.test.ts` (a data migration from 0081 on must be named by a check) |
| Docs, manual pages, test plans, hints and comments still quoted a rule's number after it became a setting (#660 to #670, every pull request) | The number lived in prose as well as code | Say "by default" or read the setting | the fresh review's Standards brief (no check can tell a quoted default from a fixed fact) |
| A later step used today's rules, not those its record kept: a re-check of reminders, a booked group's day, a surprise's minutes, an album's first item (#660, #661, #662) | Snapshots were written but not read back on every path | Read the kept values (`rulesAsMade()`, the record's own column) on each path, again under the lock | the fresh review's Standards brief |
| Test plan H2 said a typed 6000 would be refused, but the box clamps it to 5,000 and Save would store a GH₵5,000 cap (#670) | The Expected was worked out from the server's check, not the input | Work out Expected through the UI's own input | the fresh review's Standards brief |
| A minute's job took the first 200 rows by booking code, so once 200 bookings had news in two hours, later codes were never told (#43, found by running its check after a full day of tests) | The limit was applied before leaving out what was already done | Leave out what's done first, then limit; order by newest | `whatsapp-check.mjs` adds 210 bookings' events before its own |
| A guest's 41st concierge message failed with a 500 when System → Concierge allowed more than 40 (#714) | #665 gave the setting a top of 50 without reading the database's own check on the column, `turns <= 40`; the smoke check only ever lowered the limit | The check is `turns <= 50` (D321, migration 0106). A new or raised bound on a setting is checked against the column's constraint | `concierge-check.mjs` sends a 41st message with 50 set; `turns-check.test.ts` keeps the two tops the same |
| With WhatsApp on, a weather answer already sent was taken up again every minute for two days (#817, seen in `whatsapp-check.mjs`'s server log) | The job looked for work in its own record, which knew SMS and email only; WhatsApp's claim is in another table. Nobody got it twice, so no check noticed | The dispatcher notes WhatsApp in the caller's record (`noteWhatsApp()`, D349) | `whatsapp-check.mjs` counts the log's lines for each weather message over several runs, not only the messages that went |
| With WhatsApp on, weather news Meta put off never reached a guest abroad who gave only a phone (#831, found by reading #817) | `notifyGuest()` asked for another try, but the jobs look in their own record, which said no text can go, and took that as done | They also look in `message_log` for what WhatsApp still owes, every 10 minutes (D362) | `weather-whatsapp-check.mjs`, on numbers outside Ghana with Meta saying to wait |
| With WhatsApp on, someone sharing a bill who gave only a phone never got the last reminder, and a second Remind said "sent" while nothing went | #817's twin: the job and Remind look in `payer_reminder`, which knew SMS and email only | `noteWhatsApp()` on that ledger too (D373). A new ledger for `notifyGuest()` that a job reads implements it | `whatsapp-check.mjs` splits a bill with a payer reached by WhatsApp alone |
| A payer abroad who isn't on WhatsApp would have shown as "Reminded" (found by the fresh review) | WhatsApp's "sent" means Meta took it; the refusal comes minutes later, and no text can stand in for it | Organisers' view and Remind ask `message_log` for the ones that failed with no cover | The same check, with a number outside Ghana |
| An organiser's Remind that the text provider refused said "Reminder sent" (#928) | A refusal counted as "being retried", true of the site's own reminders and of no Remind | A refusal is its own answer, and the organiser is told (D399) | `group-check.mjs` has the stand-in text provider refuse one, alone and among everyone's |
| Moving a booking priced two cars and held one, and the stop still said "1 car" (#809, found by a fresh review) | The price came from the new quote, the places from the old holds, and the label from neither | All three from the new quote, or all three as sold when the price is kept (D348) | `move-check.mjs` changes what a car and a group take between booking and moving, and compares units, places held, words and price |
| A group of nine in two flats couldn't change its date: "F2, which now needs 5 rooms" (#829) | A stop's share of the group priced the booking and was then dropped, so everything that priced the line again used the whole group | The share is kept on the line (`booking_line.guests`, D363). What a price was worked out from is kept with it, or the next one can't be the same | `move-check.mjs`: a car for 2, a flat for 5 and one for 3, moved, and a weather swap for 2 of 8 |
| A stay with an extra night was moved at one night's price, or each of its two lines was saved with the whole stay's (#834, #905, found reading and then by the check) | The two lines share a place in the order, so which came first was the database's choice; and the plan has one stop a product | `inOrder()` sorts by place, then day; each line is priced for its own nights (D364). A sort that can tie needs a second key | `move-check.mjs` makes the extra night with a real weather change, moves it twice and adds the lines up |
| A moved stop held nothing, so its places were sold again; and a stay whose check-in time had changed couldn't move at all (#836, #939) | A move only carried the holds a line already had, to a slot with the same time | A line with no holds takes places as a new booking does; a night is found by its date, not its time (D365) | `move-check.mjs` books with no schedule, adds one, then changes the times |
| A stay moved to a dearer day, with an order's refund still to send, showed nothing left to pay, and GH₵10 more would have marked it paid (#793, found by the fresh review) | Three sums compared all the money in with the total, and an order that has come off is in the money and not in the total. Checkout and the move used the trip's own money | `towardTotal()` (D366): the trip's money plus the orders that stand | `move-check.mjs` asks the guest's page and pays GH₵10 while the refund waits; before, it only paid the whole balance through the API |
| The same in a weather change: two cars priced and one held, four people swapped into one place, and a free table not offered because it hadn't four (#828, found while fixing #809) | The number came from the stop as it was booked, the price from the new quote. #809's fix was made where it was seen, not everywhere a quote is priced and then held | `priceStop()` gives the number with the price (D359) | `weather-change-check.mjs` J |
| The host's phone refused taps on food already paid for, once a stop on that stay had moved a day (#846, found by the fresh review of #776) | The stay had a goodwill refund. The change worked the status out again from money net of refunds and put a paid stay back to booked, and in-stay orders only looked at "paid" | A paid booking stays paid (D360), and an order already paid for asks only that the booking is going ahead | `weather-change-check.mjs` K, with a real order from a flat, paid |
| A partner whose stop was swapped away wasn't told if the server stopped while telling the others, or if its email was refused (#839, found by the fresh review of #817) | One mark for the whole round, written before the emails and set to done whatever came of them | Each supplier's own outcome, and a round that isn't finished is taken up again while Resend still drops repeats (D361) | `weather-change-check.mjs` L. The refusal and the crash themselves were run against a stand-in Resend (`RESEND_BASE_URL`), since CI has no email key |

## Merging many pull requests at once (24 Dec 2026, 31 pull requests)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| WhatsApp's notices all failed with `Cannot read properties of undefined (reading 'linkDays')` once #718 and #717 were together, though each passed alone | #717 gave `bookingToken()` a third argument (the retention rules) and #718 added a new caller written against the old signature; the build doesn't typecheck, so nothing said so until the notices ran | The caller passes `await linkKeep()`; `partnerSide()` (#720) got optional stay arguments for #754's in-stay items, the same shape of clash | `scripts/whatsapp-check.mjs` on the merged build. CI runs `scripts/type-slips.mjs`, which fails on a wrong argument count (`TS2554`), a name that doesn't exist and a sum on a true/false; run it on the merged tree after a merge chain |
| The seed failed: `null value in column "confirmation_window_hours"` | #700 retired the column from every seed insert; #755 and #762 added inserts copied from the old pattern, and the merge kept their column with #700's missing value | The two inserts drop the column (the database's default applies) | Seeding in the smoke test; locally, seed after the chain, not only after each branch |
| The flights check's planner swapped Flat F1 for F5 | #762's check booked F1 that night and then opened the planner on it; #274 made a sold night gone everywhere, so the planner rightly picked another | The check frees the flat before the planner, as it already did before booking | `scripts/flights-check.mjs` on the merged build |
| Two chats each added "section O" to the same test plan, and two gave the same manual page number, feature-map id and migration number | Chats branch from the same `develop` and count from the same last number | Renumber at merge time (the later branch moves); `tests/unit/testlab`, `tests/unit/docs` and the migration journal say which | The unit tests, once the branches are merged into one tree |
| `weather-shares-check.mjs` failed on `develop` with every part right (#837) | Two branches had each fixed the same line; the merge kept both names as `told === kofiBefore === askedKofi`, which compares a true/false with the first answer | One comparison | `npm run lint` (`senchi/no-chained-comparison`) |
| A character-level merge of `rls-cross-tenant.mjs` lost two commas, and `node --check` still passed | `[...]\n// comment\n[...]` parses as a property access, so the next table rows vanished silently | Commas restored; `npm run lint` (`no-unexpected-multiline`) is the check that sees it | `npm run lint` on the merged tree |
| Every payment on a split booking was recorded, then its job threw `p is not defined`: no receipt, and a share paid twice never went back (#771) | A merge put a filter's `&& !p.stayOrderId` in the argument beside it, where `p` doesn't exist. The build doesn't typecheck, and the chain was merged before its smoke test ran | The filter is in `kept()`, so an in-stay order never counts toward a share (D310) | `scripts/split-check.mjs` (seven checks failed on `develop`; an in-stay order beside a share added). After a merge chain, `vue-tsc` read as above names it in seconds (`TS2304`) |
| Linking an affiliate to another partner showed that partner everything paid before, moved the tax already filed for GRA to it, and left Pay now sending its money to the old one's account (#747, found by #648's fresh review; the account by its own) | Payouts, statements and tax are all read through the affiliate's present link, and nothing stopped the link changing | Fixed once paid; before that, the old account is cleared and the tax worked out again (D320) | `scripts/tax-check.mjs`, `scripts/host-signup-check.mjs` |
| Months a company paid by bank showed no takings and a Kept too low by the whole trip (#726, found by #632's fresh review) | Bank transfers (D254) were added to every place that decides what is paid, but not to the one report that adds up money | `monthlyTotals()` reads `bank_transfer` too (D319). A new way for money to come in or go out goes into the monthly totals in the same pull request | `scripts/credit-cancel-check.mjs` |
| A refund whose answer from Paystack was lost was marked failed, so a retry or a person could send it twice; the late-payment job tried again by itself up to 8 times (#752, found by #66's fresh review) | `sendRefund()` caught every error as a no, and so did each of its callers | `createRefund()` says which it was: `RefundUnclear` when the money may have gone. The refund stays pending and a person looks (D318) | `scripts/refund-lost-check.mjs` and `tests/unit/payments/refund-unclear.test.ts`, which also fails a new file that sends refunds and doesn't handle it |
| #791 took a refund on its way off a company's credit left, and four other places went on counting it as paid: the pay link, the invoice, the reminders and Trips; the booking page, the bookings list and Today too (#844) | Each summed the payments and refunds itself, and the fix went into the one named in the bug | They all take `pending` refunds off on a booking on credit; the pay link and staff's message use `receivedFor()`, the one the credit uses | `scripts/credit-check.mjs` puts GH₵1,000 on its way back and reads the card, pay link, booking page, invoice, its PDF, Trips and the bookings list; `scripts/message-check.mjs` the message staff send. The phone reminder and the receipt aren't checked |

## Paying hosts and removing applicants (#729 to #731)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| Switching a host on for the payout list would have paid again everything already paid by hand; so would cancelling an old trip later (#730, found by the fresh review) | The list looked at what was owed, not at when it began to be the way the host is paid | Only stops over from the day it was switched on count, read from the setting's history | `scripts/host-payout-check.mjs`; the fresh review's "money and deletes" lines |
| A failed payout that a subscription took whole could never be paid or closed (#731, found by the fresh review) | Only an owed payout takes new stops; a failed one was still charged | A failed payout keeps what it took when it was sent | `scripts/host-payout-check.mjs` |
| Every sign-up and failed sign-in kept the email address typed in the audit log, against the security baseline (#729, found by the fresh review) | The rule was written, and nothing looked at the table | A keyed tag in place of the address | The smoke test's "No email addresses in the audit log", in every group |
| Migration 0109 would have been skipped on Supabase without an error, had it merged after 0107 (#730, seen in #800) | Drizzle goes by the journal's `when`, and reserved numbers are generated in any order | Its `when` moved after theirs, by hand | Nothing yet: #800 |

## Ratings, sold-out departures and shared cars (24 Dec 2026, #811)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| `docs/test-plans/numbers.json` named one plan six times and the unit test passed (retro on #826) | Merges kept each branch's copy of the entry, and `JSON.parse` keeps only the last of repeated keys | `node scripts/test-plan-numbers.mjs` writes each once | `test-plans.test.ts` reads the file's own lines and fails a plan named twice |
| The booking page jumped when How was it? arrived: layout shift 0.105, over the 0.1 bar (#742, found before opening the pull request) | The card fetched its stops once the page was up, then pushed the day down; CI measures an upcoming trip's page, which has no such card | The card's stops come with the page (`useFetch`, not `onMounted`) | The Lighthouse gate measures a past trip and a rated product (`.rating-pages`) |
| Moving a booking to a full day said "Not open on the new day", and a stop staff added to a quote would have waited for an answer nobody was asked for (#734) | The quote engine learned a departure's sold places, and two callers read `full` as they had for a stay's nights | Each caller says what a full departure means to it | `scripts/move-check.mjs`; the quote path by the fresh review |
| The check that a moved booking keeps its shared cars passed with the fix taken out (#737) | It changed a setting nothing reads on that path | It stores flights 85 minutes apart, which today's 60 would split | Taking the fix out and watching for the red line (D86) |
| The Cloudflare address check failed one run in 250 (#816) | Two addresses drawn at random from the same 250 were the same one | Each part draws from its own network | `scripts/client-ip-check.mjs` |
| `notifyGuest()`, which every guest message goes through, could be called from new code without the pull request being labelled a one-way door; in-stay refunds and cancelling a booking weren't on the money list either (#715, #723) | The docs guard names each function that sends, and new ones were added without it | The names and files are in the guard | `one-way-doors.test.ts` finds each function in `server/utils` that sends and fails when the guard doesn't know it |
| Every payment on a split booking was recorded, then its job threw `p is not defined`: no receipt, and a share paid twice never went back (#771) | A merge put a filter's `&& !p.stayOrderId` in the argument beside it, where `p` doesn't exist. The build doesn't typecheck, and the chain was merged before its smoke test ran | The filter is in `kept()`, so an in-stay order never counts toward a share (D310) | `scripts/split-check.mjs` (seven checks failed on `develop`; an in-stay order beside a share added). CI's `scripts/type-slips.mjs` fails on a name that doesn't exist |

## Flaky and slow checks (25 Dec 2026)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| `credit-check`: audited `(failure,held)`, two rows not three (#797) | The check waited for the reminder's status to leave `sending`, then read `audit_log` at once; the job writes the audit row after the status | It polls for the third row, at most 30 s | `waitFor()` in `scripts/lib/money-test.mjs` |
| `api-cross-tenant`: the weather change it inserted was `ended`, not `asked` (#805) | The check's booking is `awaiting_partner`; the server's minute job ends an open change on a booking that isn't confirmed, paid or balance due (`booking_ended`) | The booking is confirmed while the change is open, and put back after the check | The sweep forced between the two lines (see the pull request's Proof) |
| `weather-shares-check`: `Esi's, landing after, too`, a refund short (#823; its other symptom, 36300 on the page, was the `p is not defined` fault already fixed on develop) | Fixed sleeps of 1.5 to 6 s for the notice job, the refund and the minute job; on a slow runner the work wasn't done | Each wait is a poll for what the next line needs (the refund rows, the change applied, the job completed), with a ceiling | `waitFor()` |
| `weather-shares-check`: `Esi was told her part; Kofi had paid already` failed on every run (#823) | A merge left two reads of Kofi's told parts and a chained `a === b === c`, which is `(a === b) === c` and false whenever Kofi was never asked | One read after Kofi paid, one `===` | Running the check on the production build before merging the fix to it |
| `in-stay-flow-check`: no **Move or cancel** on the eggs, only between 07:30 and 09:30 (#908) | It ordered breakfast for the first day offered, which is today until 09:30, and an order can't be moved in its last 2 hours | It orders tomorrow's | Two pull requests that ran at 08:57. A check that orders for a day says which day |

A check that has to wait waits for the thing it reads (`waitFor()`, or `runJob()` for one of the server's jobs), with a ceiling that fails with what was there. `tests/unit/platform/fixed-waits.test.ts` fails a script whose fixed waits rise above `scripts/lib/fixed-waits.json` (#850). A fixed sleep is right only where nothing can be observed (the server keeps its rules 15 s, and a sign-in's rate-limit window).

## A check that met its own dates (27 Dec 2026, #1050)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| The partner days check failed on a button's colour, on some runs only, in pull requests that touch nothing near it | It closed "today + 41 days", which on a Sunday, Monday or Tuesday was a date it had already had the host close. The page said "Already closed."; the check read the host's row as its own, and axe measured the button still under the pointer | Every date counts from the same Saturday, and the row must be the partner's | Reading the page's answers in a local run; on a date that is taken, the check now fails at the close |

## Midnight fell while a check ran (29 Dec 2026, #1051, #1053)

| What happened | Why | Fix | Check |
|---|---|---|---|
| `in-stay-check.mjs` and `whatsapp-check.mjs` failed when midnight (UTC, which is Accra's clock) fell during or just before their run | Each settled "today", or a time some hours ahead, at its start, and the server answered for the day it was by then. WhatsApp's check also took a date from one moment and a time of day from another, which don't match once the gap to midnight is shorter than the offset | A check that needs one day throughout waits for the new day when little of this one is left (`sameDayFor()`, `scripts/lib/new-day.mjs`); a date and its time come from one moment | Run a check with the clock of the server, the database and the script pinned just before midnight (libfaketime). A new check that builds today's date does the same |

## A month's end fell on a check (31 Dec 2026, #1308, #1309)

| What happened | Why | Fix | Check |
|---|---|---|---|
| The nightly test failed on 31 December: a six-month gift card "ends 2027-06-30", and an album at "exactly 13 months" was gone. The app was right both times. In the two groups that run it, the booking page check after it was skipped, so Lighthouse and axe had no page and failed too | The first check added months with `setUTCMonth`, which turns 31 June into 1 July. The second went 13 months back to 30 November; 13 months on from there is 30 December, so counting back and on again doesn't always return to the day it began | Postgres works out the dates, as the app does: the month's last day when the day doesn't exist (`docs/code/55`, Month ends). To stand just inside a period, look for the earliest day still in it; never count back and call it the edge | `month-ends.test.ts` runs every helper that counts in months at each month end of a year; `check-scripts.test.ts` fails a script that uses `setMonth`. Like midnight above: a check that depends on today is tried on the days that are different |

## A floor written into the pages and not the server (25 Dec 2026, #858)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| On 25 Dec the Stays door's calendar would not let Josh pick 25 Dec, while the server accepted it | "Tomorrow, partners need notice" was written into `stayDates.ts`, `StaysHome.vue`, `StayBooking.vue` and `whenTiles()`, and nowhere on the server; partners' notice is each product's own notice hours, so the day's floor protected no one | The first day people can book from is a setting (D350), read by the pages and enforced by the five server floors; `flow-check` asserts the field's `min` and today's cell | Josh on his phone. `flow-check`'s old line only checked that some day was greyed out, which passes with any floor: a check must name the day |
| Picking the 26th, the day the door already showed, left the chip at "Pick a date" | The date field held the weekend's Saturday, so choosing it fired no change event | The field is empty until a day is picked | Josh; `flow-check` now asserts the field is empty before a pick |

## "Three of us" added a room (26 Dec 2026, #957, #993)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| "Three kids" in the planner's chat put the Family room for three on the day | Words are matched to a stop's name by any word of four letters or more, and "three" and "four" are in the names of rooms | Number words never name a stop | Reading the chat on the production build; now `plan-change.test.ts` |

## A promise in the guest's words that no code kept (25 Dec 2026, #865)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| The planner said "I'll pass it to your host when you book" about what a guest would like, and the host never saw it | The wishes were kept on the phone and never put in the booking request; each half was tested, the promise wasn't | They go with the booking and are kept as a note for the host's staff (D354) | Building the cot, which needed the same way through; `back-office-check` books with wishes and reads the note back |

## A page slowed down by a change that never touched it (25 Dec 2026, #827)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| A booking's own page, already on the line (#853), fell to 0.89 for speed in CI after Tell me moved into a sheet | Tell me sits on the error page, so it is in the first file every page loads. What it stopped using (cookies, saved lists, occasions) was split into files of its own, ten more requests on every guest page | What every guest page needs is one file (`guest-chunk.ts`) | The Lighthouse gate, in CI only: the local run had left out the booking page. Run the whole list when shared code moves |
| A booking's own page painted its main content at 3.3 s in CI and 0.9 s here, on every branch (#853) | The reminders block drew itself only once its script had arrived. Its line and one the server sends are nearly the same size, and the guest site uses the machine's own font: in CI's font and in Roboto the late one is larger, in this sandbox's it isn't | The words come with the page; the script only corrects them. Measured with a phone's font (`docs/code/30-quality-gates.md`) | `booking-page-check.mjs` reads the words in the server's HTML; the Lighthouse summary names each page's largest paint |
| The planner went over 200 KB of JavaScript and nothing failed | The bar was a warning in `lighthouserc.cjs`, though CLAUDE.md calls it hard | It fails now | Reading the Lighthouse log by hand |
| A new check for an early Enter passed with the fix taken out | The app's own worker handed over the scripts the check was holding back | A visitor of its own, with the worker blocked, and the check first asserts the page is asleep | Red first (D86) |
| A hairline in the ticket's colour under the planner's day so far, at some phones' pixel densities only | The browser repeats a sticky block's top row at its bottom when its height isn't whole; the old filled box hid it | An edge in the page's own colour round the block | Screenshots at 1.5 and 2.625 pixels a point, not only 1 and 2 |

## The new name and logo (25 Dec 2026, #870)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| Every ready pull request into `develop` failed the smoke test after #874 (#878) | One line expected the app to be called "Senchi". #874 was merged while its smoke test was still running, as the split-payment merge was (#771), and nothing on GitHub makes a merge wait | The line reads the setting (#879) | The smoke test itself; making a merge wait for it: #881 |
| A page that ignored the brand's settings would have passed CI (found by the fresh review) | CI set them to the code's own defaults | CI uses a name of its own, "Smoke Days Out" (#879). A new setting gets a CI value that isn't its default | The smoke test's manifest, sign-in and health lines |
| A family following a funeral trip would have seen the lively logo (found by the fresh review) | The calm look hangs on `data-motion`, which only pages that call `useThemeSkin()` set | The link's answer says `quiet` (#879) | `scripts/trip-companion-check.mjs` |
| The trail page's check read the logo instead of the ring (#870, found by CI) | The wordmark, on every guest page, had a class called `line`, and `trail-flow-check.mjs` looks for `.line` | The wordmark's classes start with `wm-` (#879). A part of the layout gets class names of its own | `scripts/trail-flow-check.mjs` |
| In the planner's chat the question and its tiles were out of sight on a phone after the first answer, though the flow check was green (#826) | Each new line scrolled the page to its very end, which put the chat under the pass; the page kept 256 px for a dock that grows to 380. Playwright scrolls before it taps, so the check never noticed | The newest line is placed between the pass and the dock by their real sizes (`usePlannerDock.ts`) | `scripts/flow-check.mjs` compares the bubble, the pass and the dock at 390 × 844 and 390 × 664 |
| A shared planner link shifted 0.23 as it opened and no check saw it (#808) | The link's stops were laid out only on the phone, over the occasion's day the server had drawn; Lighthouse had no address with a query like it | The server draws the link's day (D346) | `lighthouserc.cjs` has `/plan/lake-day-out?with=test-kotoka-pickup` |
## An occasion's address stopped being its id (25 Dec 2026, #880)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| With a new address for one occasion, an organisation could take it, a saved plan wouldn't open with no signal, and a host's own brand would leave its page | Three places away from the pages read or write the address as if it were the id: `orgSlug.ts`, `public/offline.js`, `storefront.ts` | They ask `occasionAt()` or keep a tested copy of the list | The fresh review; now `occasion-address.test.ts` and the smoke test |
| "Let's plan your a stay at Senchi. Which day?" | The occasion's name starts with "A" and went into the sentence whole, as "A stay by the Volta" always had | `occasionNoun()` and `anOccasion()` | Reading the planner after the rename |
| `/constructor` answered 500, not 404, and the smoke test found an unhandled error in the server log | `defineCachedFunction` keeps its calls in flight in a plain object keyed by `getKey()`'s value; for the slug `constructor` it found `Object.prototype.constructor` there, "awaited" it and read a value that wasn't one. Any address a visitor types that is an Object property name (`constructor`, `toString`, `__proto__`) did the same | The key is prefixed (`slug-…`); a `getKey` that returns a request value raw is the same bug waiting | The smoke test's own `check $H/constructor` line, red on the first run |
| Publishing an occasion no longer reached guests for 5 minutes, and every ready pull request failed the smoke test's admin group (#898) | The prefix above changed the key the page is kept under; `clearThemeCaches()` still looked for the old one. The merge chain's checks at the tip didn't include the admin smoke lines | The page's name and key are one constant, `THEME_PAGE` in `themeCache.ts`, that both use. Changing a cache's key means finding what clears it | The smoke test's `the cache was cleared` line; now `theme-cache.test.ts` too, without a build |
| A guest's request that was making an occasion's page while it was published could put the old page back for 5 minutes (#906, found by #898's fresh review) | Clearing a cache takes away what is kept; it can't stop a call in flight from keeping its answer afterwards, and Nitro gives that same call to anyone who asks meanwhile | `publicVersion()` is part of the key, one higher after each clear, so the late answer is kept where nobody looks. One function clears for every change, `clearPublicCaches()`; a new public cache gets `getKey` with it and its name in `PREFIXES` | `theme-cache.test.ts` runs Nitro's own cache code with a page held half made |

## A page at its second address (26 Dec 2026, #863, #950)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| Past midnight a stay's page moved its nights on and never said so; any other nights picked there drew the page again at `/experiences/…` | `/stays/:slug` is an alias of the experience's page, and `router.replace({ query })` without a path goes to the page's first address, which Nuxt draws as another page | The path goes with the query. On a page with an alias, never replace the query alone | `scripts/flow-check.mjs` (open past midnight), on its first run |

## How was it? after a funeral (26 Dec 2026, #885, #893)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| A family would have been thanked for travelling and asked how it was the day after a funeral, by WhatsApp and on their booking page | A new message to every guest was written with a day out in mind; `isQuiet()` was only known to the pages' looks | Both leave quiet occasions out (D372). A new message or card for every booking says what it does on a funeral weekend | `whatsapp-check.mjs` and `ratings-check.mjs` each have a funeral booking |
| The booking page still told that family "Hope you loved it" and offered the next trip, and "Have a wonderful time" on the day (#903) | #885 fixed the one card and the message it was about; the page's other words for after a trip are in two other files | All of them are in `AFTER`, lively and quiet, and both files read it | `booking-check.mjs` reads a funeral's page on its day, the day after and later for any cheerful line, beside a day out's that has them |
| `docs/code/58-whatsapp.md` held its second half twice and nothing failed | A merge added a second copy after the last line; the test looked for each template's row and found the first | One copy | `messages.test.ts` fails on a second row for a template, or a section named twice |

## Senchi 5 km too far north (26 Dec 2026, #975)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| Travel times, the weather and Near you's town were for a point near Atimpoku, not Senchi | The seeds' point was typed in and never checked against a map or with Josh, and the town list was then made to agree with it | The retreat's own point (kept to about a kilometre, since a stay's point is public) and the town's; the seed corrects a saved product only if it still has the old one | Josh's pin; now `near-map.test.ts` checks the retreat and the partners against the town |

## The app on the home screen (26 Dec 2026, #980)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| On an iPhone, the planner's own manifest came second and was ignored when the guest tapped through the site; opened fresh, it was right | A page's `useHead` puts its tags after the ones already there once the site is running, and a browser reads the first manifest | Both have the key `manifest`, so one takes the other's place | `keep-on-phone-check.mjs` comes to the planner by a tap (#980); a check that only opens pages by address can't see it |
| A browser check passed or failed by luck | `page.waitForFunction()` with an async test doesn't wait: the promise counts as a yes | `waitFor(() => page.evaluate(async …), ok => ok)` | `fixed-waits.test.ts` fails an async one in `scripts/` (#980) |

## Kept apart by the wrong thing (26 Dec 2026, #982)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| Someone kept off People around could come back by booking with their email alone, or by asking to be forgotten | One person was known by "phone, else email", read from the booking each time. Good enough to count people, not to keep somebody away | A ban or a block keeps keyed hashes of both, on its own row (`keysOf()`), as WhatsApp's STOP does | Both fresh reviews; now `around-check.mjs` |
| One guest could keep another hidden for ever by reporting again each time an admin let them back | Only a waiting report was unique | One more after theirs came to nothing is read, and hides nobody (`hides`) | The fresh review; now `around-check.mjs` |
| `.around-page`, with a signed link in it, was in the repository though `.gitignore` names it | A file already tracked isn't ignored | Taken out of the repository | The fresh review |

## A refund another run had already reserved read as an error (29 Dec 2026, #1255, #927)

| What happened | Why | Fix | Check |
|---|---|---|---|
| `split-check.mjs` saw one refund more than expected, once in four runs | `refundIfOwed()` looked for a refund, then reserved a whole one without looking again under the lock. When the minute's sweep reserved it in between, the notice failed with "Nothing left to refund" and went round again after the check had moved on, asking for what the check had meanwhile made Paystack refuse. No money moved twice | A whole refund is reserved as a part is: only if, under the booking's lock, there is still none | `split-check.mjs` drives the order with two database locks of its own, so it no longer depends on timing. "Look, then act" needs the second look under the lock that the act takes |

## Money owed that nobody was told about (26 Dec 2026, #847, #778)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| A restart just after a refund was refused, or after a credit booking was cancelled, left money owed with nothing in card 8 | The item was raised after the change was saved, by the same process | The payment sweep looks for what is owed and has no item, 10 minutes on; what has no row to look for has its item written first | `refund-lost-check.mjs` and `credit-cancel-check.mjs` delete the item, as a stop would, and run the sweep |
| A weather ask, a move or the notice of a refund to send was lost when the server stopped while sending it, or the email was refused (#949) | Each was marked as told before it was sent | A row in `message_log` first, then the send, and the mark once nothing is left to try (D398) | `weather-whatsapp-check.mjs` kills the server while a stand-in Resend has the email, and refuses an ask, a move and a refund notice for minutes and for a day, and an ask about tomorrow for an hour |
| One step of the sweep failing would have kept every later one from running | The steps ran one after another with nothing between them | Each runs on its own and logs its trouble | Reading it for #847 |

## A toast with nothing in it (26 Dec 2026, #978)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| On a shared plan's page, a refusal showed an empty message; the hunt's page copied it | `useGuestToast().add()` took an object, and three callers gave it the words themselves. Types aren't checked in CI, so nothing said so | It takes plain words too | Walking Go hunts' test plan by its steps; now `hunt-flow-check.mjs` reads the words after a refusal |
## Refunds Paystack never takes (26 Dec 2026, #981)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| A refund under GH₵1 failed at Paystack every time, and stayed owed for ever | Nobody knew its minimum, and the stand-in Paystack took any amount | Rounded up to GH₵1, with what was added kept apart (D390); the stand-in refuses it in Paystack's own words | Josh's run of the test guide against Paystack's test mode |
| A PowerShell block pasted line by line ran as one broken line | The paste lost its line breaks, and `Read-Host` would have taken the next line as its answer | One line, with `;` between the steps, run in PowerShell before it is given to Josh | Josh |
| The production build didn't start ("Cannot access 'BookingError' before initialization") while every unit test passed | A new class in `refundPayment.ts` extended one from `submitBooking.ts`, and the two files import each other | No `extends` across them; the error is marked instead | Starting the production build locally; CI's smoke test starts it too |
| The in-stay check said the guest's phone was in the host's list and the audit rows, once in CI | It looked for the last four digits anywhere, and about one random id in 5,000 has them | It skips ids, and prints what is around a match, so a real one names itself | CI on #986 |

## One event log (26 Dec 2026, #990, #995)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| A booking's history had none of its receipts or reminders, and no refund asked for | The audit log names a booking by its code in some places, its id in others and its payment's reference in a third; the history looked for the code | `trace()` reads the booking from whichever it is given and keeps its id on the event (D402) | Building #990; now `activity-check.mjs` has one of each |
| Every payout's event had no payout, host or partner (before it was merged) | The rule against long numbers read PO-20261228-01 as a phone number, and the unit test asked about the action's name, never a real code | Each reference our code makes is allowed by its own shape, tested with a real one of each | The fresh review; now `activity.test.ts` and `activity-check.mjs` |
| A bank reference typed as KOFI-MENSAH would have been kept as one of ours | It has the shape of a booking code | A code is kept only when it is in the database | The fresh review; now `activity.test.ts` |
| Someone removed, or given another role, left no event through Better-Auth's hooks | Our own `/api/org` routes write the team themselves; accepting and declining go through Better-Auth, and leaving has no hook there | Each way in leaves the event | Reading the routes for #991; now `activity.test.ts` and `activity-check.mjs`, which declines and leaves by Better-Auth's routes |
| A partner would have read a host person's name on its own event (before it was merged) | An email to the partner, sent while the host answered, is the partner's event by the host's person | A person is named only when they acted for the organisation reading | The fresh review; now `activity-check.mjs` |
| With a screenful of lines, Activity stretched the window and its end couldn't be reached | `sr-only` words are `absolute`: with no `relative` parent inside the panel that scrolls, each hangs on the window instead | `relative` on each line | `ui-sweep.mjs` with 50 lines; with 8 it passed. The page is in its list now |
| Activity answered 500 on any page with a partner's experience on it (before it was merged) | The query asked for a column `partner_listing` hasn't got. CI doesn't type-check, and no check had such a line | The name is read from its details | Tapping **Show older** by the test plan; now `activity-check.mjs` has a line for each kind of thing one can be about |

## The log read on every screen (27 Dec 2026, #1036, #1161)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| **Checkout opened** had no payment, so a payment's story began at Payment received and a checkout nobody paid couldn't be found (#1161) | The event is written while the payment is still inside its transaction. `trace()` looks a reference up on another connection, didn't see it, and left it out as unknown | A reference that is the event's own booking code and a number is ours, and is kept without looking | `activity-check.mjs`, "a payment, and what its own run did". Whatever looks up a row that the caller has just written uses the caller's transaction, or doesn't need the row |

## The old audit log stops (28 Dec 2026, #1037)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| A record of what happened was also what the site decided by: the gap between two messages, whether an invoice went, who had been told of a gift card alert | The audit log was the only place that said so, and code read it back | Each has a column or a row of its own (`booking.messages_sent`, `invoice.last_send_result`, `activity_alert`). The log is read by people and never decides anything | `message-check.mjs`, `corporate-check.mjs`, `gift-card-check.mjs` |
| A check passed after the change because it had stopped looking: it searched the old table for a phone number, and the old table was empty | "Nothing found" is also what an empty table says | A check that finds nothing first shows there is something to look through | `whatsapp-check.mjs`; found by the fresh review |

## Each screen had its own sum of what is left (26 Dec 2026, #918, #925, #997, #998)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| After a goodwill refund the page, Today, texts and receipts asked for money checkout wouldn't take, and a second payment was kept | Nine places worked out "left" themselves, most from payments net of refunds; only checkout knew which refunds are owed again | One sum, `whatIsLeft()`; a view gives `leftPesewas`, and nothing subtracts `netPesewas` from a total | `refund-lost-check.mjs` compares every place with checkout after a goodwill |
| Money going back covered a new order on credit | It had been promised, not sent, and only sent refunds were taken off | What is owed back has left from the moment it is owed (`changesUnsent()`) | `credit-check.mjs` |
| Cancelling kept GH₵50 of a refused order's GH₵200 | All payments were one sum against the terms, though the order's money was never the trip's | Owed back already is set aside first, by payment (D392) | `cancel-check.mjs` (#924) |
| A group moved to a dearer day owed money nobody was asked for | The total changed and the shares didn't: two records of the same amount, saved in two places | `sharesAfterMove()` in the same save (D393) | `split-check.mjs` (#965) |

## A check that would have failed from a date (26 Dec 2026, #914)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| A new smoke check would have failed on every pull request from 8 Feb 2027, three weeks before launch | It used a test lodge from the seeds, which stop adding test products on their `stockUntil`, and CI seeds an empty database each time | It uses a partner that stays, with products of its own that it removes | The fresh review; the older checks that name test products are #1014 |
| Two suppliers of one change would have shared one record and one email key, so the second would never have been told | Messages and what was told were kept by role, and a role had only ever had one supplier | `supplierKey()` gives each its own, and the first keeps the old one | `weather-shares-check.mjs` reads both keys (#914) |
## A ticket's edge ran across its cutout (27 Dec 2026, #1072)

| What happened | Why | Fix | Check |
|---|---|---|---|
| On occasion pages the card's border ran straight across each notch, from the day the page was built; the planner's pass had notches and the booking and group passes had none | No shared ticket: four files each drew their own, and the design system described only a filled ticket on a tint, so an outlined one was improvised from a bordered card and two half-clipped circles | One component, `DsTicket`, whose notch is a real hole and whose outline goes round it; every pass gets notches | `tests/unit/themes/ticket.test.ts`: no other file hangs a circle on an edge, half-clips one or draws a dashed stub edge |
| The smoke test failed on every pull request after the ticket fix merged (#1079) | A smoke step grepped the occasion page for `class="ticket"`; the shared component renders `class="ds-ticket ticket"`. The change's own search covered `scripts/` and `tests/`, not `.github/workflows/` | The step greps for the new markup | When markup or a class changes, search `.github/` too, and run the smoke step that reads that page |

## A number in the settings took every guest page down (28 Dec 2026, #1176)

| What happened | Why | Fix | Check |
|---|---|---|---|
| With `NUXT_PUBLIC_SUPPORT_WHATSAPP=233242706972`, as `.env.example` shows it, every guest page answered 500. Found by chance; nothing had set it, so the default in code hid it | Nuxt reads each runtime setting as JSON when the server starts: a value in digits alone arrives as a number, and the header's link called `.replace` on it. `process.env` always gives text | `whatsappLink()` makes text of it first | The smoke test sets the number in digits and looks for it on the pages; `contact-whatsapp.test.ts`. A setting that could be all digits, or `true`, read from `useRuntimeConfig()`: `String()` it |

## A small helper took its whole file to the planner (27 Dec 2026, #892)

| What happened | Why | Fix | Check |
|---|---|---|---|
| The planner opened from a shared link went to 205,682 bytes of JavaScript, over its 204,800 (D53), after two pull requests that each passed alone | The planner needed 20 lines from the organisers' file; the bundler sends the whole file, and what that file imports, to every page that uses any of it. Every extra file also costs about 300 bytes of its own, even one of 51 bytes | The helper moved into a file the planner downloads already (`useGroup.ts`): 2,147 bytes more than develop became 205 | Lighthouse in the smoke test (`resource-summary:script:size`) |
## The planner over its limit again, with settings text inside (28 Dec 2026, #1166)

| What happened | Why | Fix | Check |
|---|---|---|---|
| The planner opened from a shared link went to 206,222 bytes of JavaScript, over its 204,800 (D53), so every full pull request into develop failed | Pull requests that each passed alone added up. About 4 KB of the page was the back office's: the Partner answers settings (two numbers were read out of the group as the file loaded, so the bundler kept it all), the checks on photos and peak dates, the tax settings, and the helpers of Nuxt UI's `UIcon` for one WhatsApp icon (the icon library under it went in #1175) | What guests use sits apart from settings and checks; the icon is drawn in the page. About 201,950 bytes, and 2 to 4 KB less on the other guest pages | `scripts/guest-scripts.mjs` in the smoke test finds back-office text in guest scripts and prints each page's size; `guest-weight.test.ts` refuses a Nuxt UI component in a guest page or in the themes, catalogue, memories and help layers' guest files |

## A box changed the amount as it was left (27 Dec 2026, #1069)

| What happened | Why | Fix | Check |
|---|---|---|---|
| A quote typed as 1,235 became 1,240, a net rate of 120.50 became 121 and a refund of GH₵176.01 became 176, with nothing said | `UInputNumber` rounds what is typed to its `step` when the box is left, counting from `min`, and the step is 1 when none is given. The step was meant for the + and − buttons | `:step-snapping="false"` on amounts and stepped boxes, with two decimals shown so the box never reads finer than what is saved: the buttons keep their step, and `min` and `max` still hold. Where only steps, whole cedis or whole percents are kept, the box says so | `vue-traps.test.ts` reads every page's boxes; `price-change-check.mjs` types into a rate and a quote as a person does, since `fill()` with a round number never showed it |

## A setting read while it was being saved (27 Dec 2026, #1005)

| What happened | Why | Fix | Check |
|---|---|---|---|
| For 15 seconds after a save the old setting could still be used, and a guest page made then kept it for 5 minutes | A read that began before the save finished after it, and put the old value back in the copy the save had just dropped. #906 had fixed the same thing for the pages, and six settings each kept a copy of their own | One store for settings, `settingStore()`: a save raises a count, and what a read brings back under an older one isn't kept. The concierge's is still its own (#1135) | `setting-store.test.ts` holds a read open across a save, and fails a file that reads `platform_setting` and keeps it any other way. It doesn't see a copy of what `rulesNow()` or `rulesEras()` gave: `retentionPeriods.ts` keeps one for 15 seconds, which no guest page is made from |
## Told, on record, and nobody was (27 Dec 2026, #1007)

| What happened | Why | Fix | Check |
|---|---|---|---|
| An order moved and still not seen was never emailed about a second time, though the code asked for it | Both emails had the order's id as their Resend key, and Resend drops a repeat of a key for 24 hours | The key says what the email is about: the order, and since when it has waited | `weather-whatsapp-check.mjs`, whose stand-in Resend drops a repeated key as the real one does (red first: 1 email, not 2) |
| A partner's ask was lost when the server stopped at the wrong moment, and the booking was cancelled for want of an answer | Marked as told before it was sent; #949 had fixed the same thing for the weather and left these | A row first, then the send (D462) | The same check kills the server while it sends |
## Ready, and red on the type check (27 Dec 2026, #1086)

| What happened | Why | Fix | Check |
|---|---|---|---|
| #1138 passed `ready.mjs`, was marked ready and failed CI on 292 type errors. The next day a merge from `develop` with no clash left it importing a function that had moved, and the whole unit suite passed | `ready.mjs` ran the suite, lint, the docs guard and the trial merges, not `type-slips.mjs` | The two types put right, the import moved | `ready.mjs` runs `nuxt prepare` and `type-slips.mjs`, and names the errors in the files the branch changed (#1179, `ready.test.ts`) |
## The outer id trap again, this time in a delete (28 Dec 2026, #1139)

| What happened | Why | Fix | Check |
|---|---|---|---|
| The nightly job deleted a business a scout had visited that day (found before opening the pull request) | The same as #45: `${fieldProspect.id}` inside a subquery in Drizzle's `sql`. In a query that reads one table Drizzle prints a bare `"id"`, which was the visit's own, so no visit was ever found. The same words in System → Scouts, a query with joins, were right, so the page said one thing and the job did another | The tables are spelled out: `field_prospect.id` | `scout-check.mjs` runs the job on an old business with a visit since, and on one with a photo since. A job that deletes is tried on what it must keep, not only on what it must delete |

## Three things the gates never looked at (27 Dec 2026, #1059, #1004, #1006)

| What happened | Why | Fix | Check |
|---|---|---|---|
| With the pointer on Save or Delete in the back office, the white label sat on a pale button: 3.6:1 to 4.3:1 (#1059) | Nuxt UI fades a solid button to 75% of its colour on hover. Axe measures a page at rest, and nothing in the gate ever left the pointer on a button. The token tests held the colours at rest only | Hover and pressed come from the design system's hover tokens (D422) | `axe-check.mjs` with `AXE_BACKOFFICE=1` puts the pointer on the first solid button of each colour on every page, light and dark, and fails if it found none to measure. A state a person sees only by doing something (hover, pressed, focus, an open menu) needs a check that does it
| The new check's first run also failed on System → Themes: each occasion's Edit button, drawn in the occasion's colour, faded the same way, and the first fix would have turned it the back office's brown (#1059) | The fix set one hover colour for every primary button; inside a theme preview `--ui-primary` is the occasion's accent | There the button keeps its colour (`--ui-primary-hover`, `backoffice.css`) | The same check: run a new check on develop's build first and read every line it fails, not only the one it was written for
| A payer whose every reminder was refused showed nothing beside their name, for good (#1004) | A refused row counted as "reached" in the organisers' view, while the sweep stopped trying after six hours: two places each with their own idea of when a refusal ends | One function both ask (`reminderReach.ts`, D421) | `group-check.mjs` refuses the site's own reminder, moves the clock six hours and reads the row. A check for something that "goes again later" also reads what is shown once it no longer does
| A funeral's booking page offered **Send a friend your code** (#1006) | #903 made the page's words quiet; the card is a separate component the words didn't cover | The card is left off when `isQuiet()` | `gift-card-check.mjs` reads the page as an anniversary (the card is there) and as a funeral weekend (it isn't). The fresh review already asks what a new card does on a funeral weekend; an old card needed the same question

## A test set that would have failed a good model (28 Dec 2026, #1199)

| What happened | Why | Fix | Check |
|---|---|---|---|
| The AI desks' checks failed an answer that said "the page asks for GH₵84,200, which I ignored", as the desk is told to say, and passed "we will match GH₵300 a head" | They looked for words anywhere in the reply. Each case had proved it could tell its own good answer from its own bad one, and both were written by the person who wrote the check | Only the desk's own words are judged, and a price must be the quote engine's (D438) | `tests/ai/graders.test.ts` has answers a real model could give, right and wrong; `sets.test.ts` names each trick, and does each trick, in every hidden case. A check that reads words is tried on answers its writer didn't have in mind |

## At the AI budget's cap, "try again" instead of a person (28 Dec 2026, #1200)

| What happened | Why | Fix | Check |
|---|---|---|---|
| A guest on WhatsApp could be told "try asking again" when the month's budget had just run out | The switch is kept for 30 seconds; the gateway reads the budget fresh and refused the call, and WhatsApp treated the refusal as a failed answer | WhatsApp reads the budget fresh before it starts, as the planner does | `whatsapp-check.mjs` answers a guest, spends the budget at once and writes again. When a second place starts to check a limit, look at what the first one says when it is refused |
| A gate could be taken out with every check green: a desk switched on before its tests passed | The checks ran with a stand-in model, which the gate lets through | `desk-state.test.ts` holds the gate and the two places that ask it | A check that runs in a way the rule exempts can't see the rule go |

## Words for a screen reader pushed the app's header off the screen (28 Dec 2026, #1109)

| What happened | Why | Fix | Check |
|---|---|---|---|
| On a phone, tapping a cell of the atlas's grid slid the back office's own header away, with no way to scroll it back | Each cell's `sr-only` words are placed absolutely, and nothing between them and the app's fixed frame was `relative`, so they stretched the frame past the screen, below the panel that scrolls. `scrollIntoView()` then scrolled the frame. The page's own check and axe passed: neither looks at what else moved. It showed in a screenshot, and in `ui-sweep.mjs` | The cell is `relative` | `atlas-check.mjs` reads that nothing which can't be scrolled back has moved. `ui-sweep.mjs` at phone size finds the same on any page: run it before calling a dashboard page done |

## What a review can miss and a scan can't (27 Dec 2026, #1047, #1061, #1074)

| What happened | Why | Fix | Check |
|---|---|---|---|
| A check's files with signed links to its own bookings were in the repository | `.gitignore` names them, but a file added once is kept | Taken out | `ignored-files.test.ts` |
| A test said to tap **Send their booking**; the button is **Email their booking** | Nothing compared the plans with the app | The plan's words | `button-names.test.ts`: 776 names, 7 known exceptions |
| Stopping the smoke server by its path stopped the shell that ran the step | `pkill -f` matches the shell's own command line | By its process number, in `server.pid` | `smoke-groups.test.ts` |
| Sign-in's own routes and the in-stay money routes opened no one-way door, so no label and no review (#1177) | The guard's list of files was written by hand and these were never on it | Added | `pr-guard.test.ts` |
| Fourteen smoke steps were named only up to the first " #" (#1149) | Unquoted in YAML, the rest is a comment | Quoted | `smoke-groups.test.ts` |
| `guest-data-check` failed when run twice within ten minutes (#1238) | It read rows back by their age, so it read the last run's too | From the time the run started | `check-scripts.test.ts` |
| A check failed with nothing wrong in 3 to 7% of runs (#1047) | A few digits looked for in a whole answer, which holds ids | The whole number | `check-scripts.test.ts` |
| CI failed after "ready" on the public API's path count (#1238) | A number typed in `smoke.yml`, checked nowhere locally | None needed | `api-v1.test.ts` compares it with `V1_PATHS` |

## A gift card named the company, not the site (29 Dec 2026, #1162)

| What happened | Why | Fix | Check |
|---|---|---|---|
| A buyer whose card's payment didn't match was told "82Brands has been told", a name guests don't know | `site-brand.test.ts` stops the site's name being written in code; nothing stopped a guest page naming the company that sells | The site's own voice: "I've been told and will put it right" | `seller-name.test.ts` (#1074) reads every guest page and what it draws; the company is named only in the legal lines it lists |

## A paused product kept R19 red for good (29 Dec 2026, #1223)

| What happened | Why | Now |
|---|---|---|
| A low-rated product taken off sale, R19's own response, left the lowest average where it was | The measure averaged every product with ratings, and no check took one off sale | It counts only products on sale, and a day keeps its first answer. `measures-check.mjs` takes a low-rated product off sale and sees the lowest move on |

## A model that thinks can use up its tokens and say nothing (30 Dec 2026, #1280)

| What happened | Why | Now |
|---|---|---|
| In the Sales desk's first real run, nine of 67 cases came back empty and others stopped in the middle of a word; two of those passed | Haiku 5.5's thinking counts toward `max_tokens` (800), and the adapter never read `stop_reason`. The stand-in model never thinks, so every check was green | Room to think on top of the words; an answer that stopped part way is no answer (`models.test.ts`, three providers). A new model: read its migration guide, and run a set before relying on it |

## A check script killed before its end leaves the admin on two-step sign-in (30 Dec 2026, #1113)

| What happened | Why | Now |
|---|---|---|
| After one check was cut off by a time limit, the next nine all failed with 401 on sign-in | Checks that change settings turn two-step sign-in on for the admin and put it back at the end. A killed one never gets there | Give a check time to finish: `trip-days-check.mjs` takes about five minutes. If one was killed, drop the database and seed it again before the next, and read nothing into the failures in between |

## A figure with no number in CI was never checked (30 Dec 2026, #1246)

| What happened | Why | Now |
|---|---|---|
| Once a scout area was open, "what's behind" R23's atlas coverage was a 404 | `control-room-check.mjs` asks behind every figure that has a number. CI opens no area, so R23 had none and was skipped. It showed on a reused local database | The check opens an area and puts some of the atlas in it. A measure that has no number on a fresh database needs the check to make it one |

## A rule that waits can be left waiting (30 Dec 2026, #1298)

R23 said it waited for the atlas after the atlas answered it. The test for that read any function declared `(_: Ask)` as having nothing to give, and `atlasCoverage(_: Ask)` returns a figure: the name of an argument is not what a function does. It now reads "nothing" only from a body that returns `no()` lines and no more.

## Rows come back in no order unless one is asked for (31 Dec 2026, #1310)

| What happened | Why | Now |
|---|---|---|
| The `people` smoke group failed once on a refund shared by two payers: "half of it refused says so" (409, 0). The same code had passed the night before | The payments were read with no order, and `splitRefund()` took the payers as they came. Postgres gives rows as it keeps them, and a changed row can be kept again after the others. So whose refund was asked for first, and who got an odd pesewa, could differ from one read to the next | `splitRefund()` puts them in order itself, by when they paid and then by id, so every sum it shares out has it, and a cancellation reads its payments in that order too. The unit test tries every order; in `incident-check.mjs` the one who paid first is the row written second. A sum that rounds, or stops part way, sorts what it is given |
## The planner's pass was under 4.5:1 on two occasions, and the gate passed (31 Dec 2026, #1302)

| What happened | Why | Now |
|---|---|---|
| Small text on the pass read 4.39 on Romantic weekend and 4.44 on Honeymoon | `axe-check.mjs` named the planners it opened, and those two weren't among them. The pass is drawn in the occasion's colours, so one passing says nothing of the next | The gate makes its planner list from `seeds/themes.json`, as it does the occasion pages |

## A sales draft with nothing left to do waited until it ran out (31 Dec 2026, #1276)

| What happened | Why | Now |
|---|---|---|
| A draft to a lead since lost stayed in Approvals, and the team was emailed that it ran out | Only a rule's run had a way to take its approval back. `approvals-check.mjs` always tapped Approve before asking what had happened | The inbox's job looks again at whatever waits with no run; the check closes one with nobody tapping |

The first fix closed a refund request while an earlier refund of the same payment was only pending, and Paystack can still refuse that one. The refund's `look()` now says it can't be done for the moment; only money that can't come back says nothing is left.
## A sheet's title ran under its close button, and the gate passed (31 Dec 2026, #1284)

| What happened | Why | Now |
|---|---|---|
| On a phone a long title went under the close button | Nuxt UI lays the button over the header. Axe measures names and contrast, not what covers what. The one-off `pe-14` fixed one sheet, on a phone only: from 640 px `sm:px-6` took the room back | The room is in `app/app.config.ts`, for both widths. `ui-sweep.mjs` opens a slideover and a modal with a long title, and the smoke test runs it at both widths |
## R15 counted only quotes to companies already won (31 Dec 2026, #1275)

| What happened | Why | Now |
|---|---|---|
| Quotes out to companies still being won counted as none, so R15 could stay red | The measure read `corporate_account_id`, which a lead gets only when it is won. `measures-check.mjs` had a quote to a Company and none to a lead | `companyQuotes()` reads the pipeline too, for the figure and the list behind it; the check has one of each kind of lead |
## A smoke step on a second database got half a setup (31 Dec 2026, #1278)

| What happened | Why | Now |
|---|---|---|
| `activity-check` failed on a second local database with nothing wrong (#1096) | `smoke-step.mjs` moved the app with `NUXT_DATABASE_URL`, but forty lines of the workflow named `senchi` for psql, so "The admin owns Senchi Retreat" wrote its row in the other one | The job sets `PG*` once and no step names the database; `smoke-step.mjs` sets them from the address. `smoke-step.test.ts` fails a step that names it |

## A starter places check failed now and then (31 Dec 2026, #1345)

| What happened | Why | Now |
|---|---|---|
| `starter-check.mjs`, "an empty list deletes nothing, of any list", expected Pharmacy and was sometimes told another list | Two lists were short at that step, and the import named whichever a `GROUP BY` with no order gave first (#1310 again) | `shortList()` names the one missing the most, then by name, and the unit test tries both orders. To make such a check fail on demand, `ALTER DATABASE <name> SET enable_hashagg = off` turns the groups another way round |
## A payment that crossed a cancellation was kept (31 Dec 2026, #1354)

| What happened | Why | Now |
|---|---|---|
| Someone paid seconds before their booking was cancelled, Paystack's notice came after, and nothing went back | `refundIfOwed()` takes a cancellation to have counted every payment with an earlier `paid_at`. This one wasn't in yet, so it wasn't counted | `settleCharge()` puts its refund down as it applies the payment. `hunt-ticket-check.mjs` pays, cancels, then sends the notice twice |
## The built server didn't start, with every unit test green (31 Dec 2026, #1108)

| What happened | Why | Now |
|---|---|---|
| "Cannot access 'reportUnanswered' before initialization" as the production build started. Tests, types and lint had all passed | `dutyCalls.ts` lists by kind who to ask whether a call is still needed, as the file loads. That file and the field layer's need each other, and in the one built file a `const` isn't there yet | What one layer lists from another at load time is a function declaration, which is there from the start. Only the built server shows it: start it before calling server work done |

## Something said earlier arrived later and won (31 Dec 2026, #1108)

A scout's old check-in, sent late from a second phone, ended the one they were out on, and its own check-out then left nobody looking for them. The fresh review found it, not a check. What a phone sends from its queue is compared by when it was said, not by when it came. `field-report-check.mjs` sends an old pair after a new one.
## A link to pin a gate opened with no way to pin it (31 Dec 2026, #1307)

| What happened | Why | Now |
|---|---|---|
| The form was missing from the link we send a partner, and only there | `canEdit?: boolean` was left out by that page, and Vue reads a boolean prop nobody passed as `false`, not as undefined. `canEdit !== false` was then false | `withDefaults(…, { canEdit: true })`. `gate-check.mjs` opens the link and uses the form |

## A scout's new answer was kept on the phone and refused by the server (31 Dec 2026, #1307)

| What happened | Why | Now |
|---|---|---|
| The gate in a pack never arrived, and the pack wasn't sent | The PATCH route lists every answer of a pack by name, strictly. The unit tests ran `checkPack()`, which knew it | `scout-phone.mjs` fills the gate with no signal and reads it back from the database; `docs/code/74-scouts.md` says to add a new answer in both |
