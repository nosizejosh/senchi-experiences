# 28 The installable guest app (#33, #96, D50)

The guest site is a progressive web app: a web app manifest, a service worker built by `@vite-pwa/nuxt` (v2, Workbox `generateSW`), an update prompt and an install sheet. Staff-facing steps (install, updates, rollback): `docs/manual/10-guest-app.md`.

## Files

| File | What it does |
| --- | --- |
| `pwa-options.ts` | All PWA options: manifest, caching rules, update checks, the kill switch flag. Not named `pwa.config.ts`, because the module loads a file with that name by itself and fails on a named export |
| `nuxt.config.ts` | Adds the module, the manifest and Apple meta tags, `no-cache` headers on `/sw.js` and the manifest, and the kill-switch handler |
| `public/icons/` | 192 and 512 icons, a maskable 512, and the 180 px Apple touch icon (the brand's mark on `--ds-lagoon-deep`, D385). Drawn by `scripts/brand-icons.mjs`, with `public/favicon.ico`: never edit them by hand (docs/code/25) |
| `layers/themes/app/components/AppUpdate.vue` | "A new version is ready" with Refresh and Later, in `app/app.vue` on every page |
| `layers/themes/app/components/InstallApp.vue` | **Get the app** in the guest footer: the browser's install prompt where there is one, the iPhone steps on iOS, what to do when the app is still on the phone, otherwise where to look |
| `layers/themes/app/components/KeepOnPhone.vue`, `InstallSteps.vue` | The card that offers the app (#980), and the pictured steps |
| `layers/themes/shared/utils/appManifest.ts`, `layers/themes/server/routes/page.webmanifest.get.ts` | The manifest, and the one with no start address for Apple's browsers |
| `public/open.htm`, `public/open.js` | Where the app starts: straight on to the trip or plan |
| `server/sw-self-destroy.ts` | The kill switch's `/sw.js` (only registered when `NUXT_PWA_SELF_DESTROY=true`) |
| `public/push/sw.js` | The reminders' own service worker, scope `/push/` (no page lives there): shows each push and opens its link (this site only) when tapped (#246, D149) |
| `public/host/sw.js` | The host app's own service worker, scope `/host/` (#66, D311, `docs/code/62-in-stay.md`). This worker leaves `/host` alone |
| `layers/booking/app/components/PushReminders.vue` | **Remind me on this phone** on the booking page (#246, D149) |
| `layers/catalogue/app/composables/usePlanStore.ts` | Asks once for persistent storage (`navigator.storage.persist()`) the first time a plan is saved |
| `public/offline.htm`, `public/offline.js` | The offline page and its list (#235, D185): precached, shown for a guest page that isn't kept and can't load. Named `.htm` because the module strips `.html` from precached URLs |
| `tests/unit/pwa-options.test.ts` | What is and isn't cached |

## What the service worker caches

Precached at install: the icons, the offline page (`offline.htm`, `offline.js`, about 5 KB), the app's first page (`open.htm`, `open.js`, 2 KB), the manifest and Nuxt's build manifest (about 20 KB), so installing costs almost no data. Everything else is cached as it's used:

| Cache | Matches | Strategy |
| --- | --- | --- |
| `senchi-trips` | Same-origin navigations to `/booking/…` and `/plan/…` (#980), and the page the app opens on, put there by `keepPage()` | Network first, 4 s timeout, 12 pages, 60 days |
| `senchi-pages` | Same-origin navigations except `/admin`, sign-in and account pages, `/api`, `/_nuxt`, a partner's agreement and a family member's view `/live/…` (once stopped it says nothing, #1383) (with or without `/fr`, `/es`), and anything with `?preview`. Which keyed pages are kept, and why: `server/utils/keyedPaths.ts` | Network first, 4 s timeout, 40 pages, 7 days |
| `senchi-build` | `/_nuxt/*` except `/_nuxt/builds/*` (hashed, never change) | Cache first, 300 files, 60 days |
| `senchi-catalogue` | GET `/api/experiences`, `/api/themes`, `/api/partners`, `/api/fx` (and below), not `?preview` | Network first, 4 s timeout, 120 replies, 1 day |
| `senchi-photos` | `https://images.unsplash.com/` | Cache first, 150 photos, 30 days |

Never cached: prices and plans (`/api/stays`, `/api/plan/quote`), anything signed in (`/api/auth`, `/api/org`, `/api/admin`, payments), back-office pages and draft previews. Network first (not stale-while-revalidate) for pages and the catalogue, so a back-office change shows on the next load, never one load late.

Adding a guest page needs nothing here. Adding a top-level path that is **not** a guest page (a new sign-in or account route) means adding it to the exclusion in `pwa-options.ts` and to the test.

## Offered in the page, and what it opens on (#980, D389)

**The card** (`KeepOnPhone`) is drawn by the server: a phone whose browser can add the app (`canKeep`, from the user agent), the setting (`rules.keep_on_phone`, in `/api/planner-rules` and the booking's view) and what this phone answered (the `senchi_keep` cookie: Not now by kind, and `app` while the app is there). The script then hides it inside the app, or where Chrome says the app is still installed (`getInstalledRelatedApps`, from the manifest's own `related_applications` entry). It needs no install prompt to show: Chrome waits for a tap and 30 seconds on the site before it offers one, and every phone's browser menu can add the app.

**What the app opens on:**

| | Android and laptops | iPhone, iPad, Safari on a Mac |
| --- | --- | --- |
| The app's storage | Shared with the browser | Its own, empty at first |
| Manifest | `/manifest.webmanifest`, starts at `/open.htm` | On a booking and the planner `/page.webmanifest`, no start address; elsewhere the main one |
| Opens on | The note `senchi:pocket` (`usePocket`), a plan or a booking until its last day | The address it was added from. A plan's is its share link with `source=app`, put in the address bar while the steps show |
| Later | Each booking's page puts its trip there, however the app was added: the soonest one not over (`pocketAfter`). One called off is taken away | A plan kept in the app wins over the link, and once a trip is booked in the app the plan's page goes there. A booking's icon keeps opening that booking |
| With no signal | `keepPage()` stores the page at the address the app opens, with its build files, when the app is added and whenever it is opened there | The same, on the app's first opening |

- **The page's manifest takes the place of the site's** (both have the key `manifest`): a browser reads only the first, and one added by a tap through the site would come second.
- **What an iPhone's plan doesn't carry:** its link has the stops, days, nights, date and group (`planShareUrl`) and an own day's mood, not times the guest chose, flights, wishes or a company's prices. The card isn't offered on an iPhone while planning by a company's link.
- **Never put a booking's link in a manifest**, nor a page's own link in one that Android reads: Chrome sends the start address to Google's servers when it makes the app, and the link opens the booking.
- `open.js` goes only to a plan or a booking (`POCKET_TO`); a unit test runs it against the same list as the site's own reader.
- `scripts/keep-on-phone-check.mjs` (smoke, lighthouse-trips group, after the paid booking's page) goes through all of it with a stand-in install prompt. What Safari does with a manifest that has no start address is only checked by hand: test plan guest booking N3.

## The offline page (#235, D185)

A family member's view (`/live/…`) has a rule of its own: network only, so nothing is kept, with the same fallback (#1383). The guest-pages rule has `precacheFallback: { fallbackURL: '/offline.htm' }`: when the network request fails and the page isn't in `senchi-pages` (on a very weak signal the worker still waits for the network when it has no copy; the 4 s limit only hands over to a kept copy), the worker answers with the precached offline page instead of the browser's own. It stays at the address that was asked for, so **Try again** is a plain reload of it.

- **Plain files.** `offline.htm` has its styles inline (the design tokens' guest colours and type, no new stylesheet to fetch) and one script, `/offline.js`, same origin (the content security policy allows it). No framework, no `/_nuxt` files, no `fetch`.
- **What it lists.** Plans: every record in IndexedDB `senchi-planner`, store `plans`, that has a `theme` and a `date` (the planner's `deck:` records share the store and are skipped), newest first, each linking to `/plan/<theme>`. Pages: the URLs in the `senchi-trips` (60 days), `senchi-trails` (60 days) and `senchi-pages` (7 days) caches, a booking with its token since it opens with nothing else, with the `<title>` each page had; the offline page itself is left out, and so is anything the worker would no longer serve (kept longer than that). The head of each page is read, not the whole page. A tap on a plan or page the phone has since dropped (past the store's limit or its days) lands on the offline page again. Everything is written with `textContent`, because names and titles come from the phone's storage. A phone with no `senchi-planner` database gets none made (the open is aborted).
- **Not `.html`.** `@vite-pwa/nuxt`'s manifest transform removes `.html` from precached URLs (it expects prerendered pages), so `offline.html` would be precached as `/offline`, which the server doesn't have, and the worker's install would fail. Keep the `.htm` name; a unit test fails an `.html` fallback.
- **Only guest pages.** The back office, sign-in and draft previews are not kept (above) and have no fallback; neither do build files, the catalogue API or photos.
- **Proof.** `scripts/offline-check.mjs` (smoke): a never-opened page offline shows it; the saved plan and the kept page are listed and open; Try again offline stays, and with the signal back loads the page; with nothing kept it says so; axe finds nothing in either state; no content security errors.

## Updates

- `registerType: 'prompt'`: a new service worker waits; it never takes over a page by itself.
- New releases are noticed two ways, both ending in `AppUpdate`'s card:
  1. Nuxt's built-in check (`experimental.appManifest`, on by default) fetches `/_nuxt/builds/latest.json` an hour after the page loads and calls the `app:manifest:update` hook when the build id differs.
  2. `AppUpdate` looks again when the page comes back to the front after 15 minutes or more (`visibilitychange`), and also calls `registration.update()`. The module checks for a new `/sw.js` every hour too (`client.periodicSyncForUpdates: 3600`).
- **Refresh**: `updateServiceWorker(true)` when a worker is waiting, then a reload. Plans are in IndexedDB, so the reload loses nothing. **Later** hides the card until a newer build.
- Pages are network first, so an app opened with a signal is always on the latest release even before the card.
- `/sw.js`, `/push/sw.js` and `/manifest.webmanifest` are sent with `no-cache`, so Cloudflare and the browser always ask Railway for them.

## Background sync (D150)

One more `runtimeCaching` rule, `POST` to `BACKGROUND_SYNC_PATHS` (`/api/interest`, `/api/guide/tell`, `/api/saves`) only: `NetworkOnly` with Workbox's `backgroundSync` (queue `senchi-sends`, kept 24 hours). A request that fails for want of a network is stored in IndexedDB and replayed on the browser's `sync` event (Chrome, Edge, Samsung Internet), or when the worker next starts (Safari, Firefox: no Background Sync API). The sign-up skips a repeat of the same contact and sends `agreedAt` (the tap's time, taken by the server when within the last day: `consentTime()`), and a save is only a count (one whose answer was lost may count twice). `InterestSignup` shows "No signal, so I've kept it on this phone" when the fetch failed with no answer and the worker controls the page, whatever `navigator.onLine` says (a weak signal still reports online); otherwise it shows the error as before.

Never queued: bookings, payments, quotes, reminders, anything signed in. Each needs the guest to see it go through (a hold lasts 15 minutes, a price can change, money must never move later by itself). `tests/unit/pwa-options.test.ts` checks the list.

## Reminders (web push, D149)

- **Asking.** `PushReminders` shows on the booking page (The day) for a booked trip still to come. Its words come with the page (#853), when the server has a key (`runtimeConfig.public.pushKey`): they are the first screen's largest paint on most phones. The server reads the phone's name for itself, so an iPhone gets the iPhone's line; mounted, the block corrects itself (gone in a browser without `PushManager`) and only then can its button be tapped. On iPhone in a tab (no `PushManager` until the app is on the Home Screen) it says to add it first. `Notification.requestPermission()` runs on the tap only (D37). On the tap it registers the reminders' own worker, `/push/sw.js` with scope `/push/` (generateSW in this @vite-pwa version has no `importScripts`, and a worker of its own keeps the app's worker, its caches and its updates exactly as they were; the kill switch doesn't touch it). It subscribes on that registration with the server's key (or reuses its subscription: one per worker, shared by every booking), then `POST /api/bookings/:code/push`. The phone keeps which booking codes it turned on in `localStorage` (`senchi:reminders`), so another booking's page shows **Remind me** rather than **Turn off**. **Turn off** sends `DELETE` for this booking only and keeps the browser's subscription for the others.
- **Routes.** Both take the booking page's signed token (not the agent's status token); wrong code or token is 404, and both are rate-limited per address. POST is refused unless the Origin is the site's address or the host the request came to (403; it stops other sites' pages, not scripts), the key pair is set (503), the endpoint is a known push service over https (400; the server later sends to it, so any other address would be server-side request forgery), and the trip is booked and still to come (409). At most 6 live phones per booking, counting every live phone but this one. A repeat from the same phone turns it back on.
- **Sending.** `push.reminders` (singleton queue, `7 * * * *` Africa/Accra) runs `runPushReminders()`: 08:00 to 20:00 only. It picks bookings that have a live subscription and a trip or balance date in the next two days, works out what is due (`remindersDue()`, pure, `layers/booking/shared/utils/pushReminder.ts`), and claims `push_reminder` (booking, kind, date) when it is new or failed; one a crash left `sending` may have gone, so it is never claimed again. The outbox: `pushAllowed()` (live, or the booking's contact on the allowlist), else `held` with a log line naming the label and how many phones; `sendPush()` checks it again itself, like the email and SMS senders. Then `sendPush()` (`server/utils/push.ts`, `web-push`, TTL a day) to each live phone. 404 or 410 ends that subscription (`gone`) and clears its address and keys, as **Turn off** does (`endedPhone()`). The status is sent (at least one phone), none (none left), or failed (the next hour tries again, until the date passes). One audit row per reminder: category `messages`, action `push_trip` or `push_balance`, booking id, code, date, phones, sent, outcome.
- **Text.** `reminderText()`: occasion, day, code, money left; never a name. The link is the booking page's signed path, opened by `/push/sw.js` on this site only.
- **Forgetting a guest** (D125) ends their bookings' subscriptions and clears the endpoint and keys.

## Install

`client.installPrompt: 'senchi:hide-install'` holds back Chrome's own install bar and exposes `$pwa.showInstallPrompt` and `$pwa.install()`. `InstallApp` shows **Install** when the prompt is available, the iPhone steps when the browser is iOS, and generic steps otherwise. It hides itself in standalone mode.

## Kill switch

`@vite-pwa/nuxt` v2 dropped the `selfDestroying` option (it now throws for that strategy), so the switch is ours: with `NUXT_PWA_SELF_DESTROY=true` at build, `pwa.disable` is set (no worker is generated, the client plugin does nothing) and `serverHandlers` serves `server/sw-self-destroy.ts` at `/sw.js`. Browsers that have the old worker fetch it on their next update check; it skips waiting, deletes every cache, unregisters and navigates open windows to their own URL. Checked in a persistent browser profile: one registration and a precache before, none after.

## Known limits

- A page never opened before can't open offline: it shows the offline page (D185), which lists what is saved.
- Sharing, calendar files and maps links (#96) are in `docs/code/27-planner.md`, "Take the plan with you".
- Reminders can't be proven end to end in CI: a real push needs a browser's push service. The unit tests cover the rules, the outbox and the sender with `web-push` stubbed; the test plan covers real phones.
- iOS shows no install prompt; the steps sheet is the only way.
