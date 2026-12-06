# 28 The installable guest app (#33, #96, D50)

The guest site is a progressive web app: a web app manifest, a service worker built by `@vite-pwa/nuxt` (v2, Workbox `generateSW`), an update prompt and an install sheet. Staff-facing steps (install, updates, rollback): `docs/manual/10-guest-app.md`.

## Files

| File | What it does |
| --- | --- |
| `pwa-options.ts` | All PWA options: manifest, caching rules, update checks, the kill switch flag. Not named `pwa.config.ts`, because the module loads a file with that name by itself and fails on a named export |
| `nuxt.config.ts` | Adds the module, the manifest and Apple meta tags, `no-cache` headers on `/sw.js` and the manifest, and the kill-switch handler |
| `public/icons/` | 192 and 512 icons, a maskable 512, and the 180 px Apple touch icon (sun over the lake, `--ds-lagoon-deep` ground). Placeholder until the brand mark (#142) |
| `layers/themes/app/components/AppUpdate.vue` | "A new version is ready" with Refresh and Later, in `app/app.vue` on every page |
| `layers/themes/app/components/InstallApp.vue` | **Get the app** in the guest footer: the browser's install prompt where there is one, the iPhone steps on iOS, otherwise where to look |
| `server/sw-self-destroy.ts` | The kill switch's `/sw.js` (only registered when `NUXT_PWA_SELF_DESTROY=true`) |
| `layers/catalogue/app/composables/usePlanStore.ts` | Asks once for persistent storage (`navigator.storage.persist()`) the first time a plan is saved |
| `tests/unit/pwa-options.test.ts` | What is and isn't cached |

## What the service worker caches

Precached at install: the icons, the manifest and Nuxt's build manifest (about 20 KB), so installing costs almost no data. Everything else is cached as it's used:

| Cache | Matches | Strategy |
| --- | --- | --- |
| `senchi-pages` | Same-origin navigations except `/admin`, sign-in and account pages, `/api`, `/_nuxt` (with or without `/fr`, `/es`), and anything with `?preview` | Network first, 4 s timeout, 40 pages, 7 days |
| `senchi-build` | `/_nuxt/*` except `/_nuxt/builds/*` (hashed, never change) | Cache first, 300 files, 60 days |
| `senchi-catalogue` | GET `/api/experiences`, `/api/themes`, `/api/partners`, `/api/fx` (and below), not `?preview` | Network first, 4 s timeout, 120 replies, 1 day |
| `senchi-photos` | `https://images.unsplash.com/` | Cache first, 150 photos, 30 days |

Never cached: prices and plans (`/api/stays`, `/api/plan/quote`), anything signed in (`/api/auth`, `/api/org`, `/api/admin`, payments), back-office pages and draft previews. Network first (not stale-while-revalidate) for pages and the catalogue, so a back-office change shows on the next load, never one load late.

Adding a guest page needs nothing here. Adding a top-level path that is **not** a guest page (a new sign-in or account route) means adding it to the exclusion in `pwa-options.ts` and to the test.

## Updates

- `registerType: 'prompt'`: a new service worker waits; it never takes over a page by itself.
- New releases are noticed two ways, both ending in `AppUpdate`'s card:
  1. Nuxt's built-in check (`experimental.appManifest`, on by default) fetches `/_nuxt/builds/latest.json` an hour after the page loads and calls the `app:manifest:update` hook when the build id differs.
  2. `AppUpdate` looks again when the page comes back to the front after 15 minutes or more (`visibilitychange`), and also calls `registration.update()`. The module checks for a new `/sw.js` every hour too (`client.periodicSyncForUpdates: 3600`).
- **Refresh**: `updateServiceWorker(true)` when a worker is waiting, then a reload. Plans are in IndexedDB, so the reload loses nothing. **Later** hides the card until a newer build.
- Pages are network first, so an app opened with a signal is always on the latest release even before the card.
- `/sw.js` and `/manifest.webmanifest` are sent with `no-cache`, so Cloudflare and the browser always ask Railway for them.

## Install

`client.installPrompt: 'senchi:hide-install'` holds back Chrome's own install bar and exposes `$pwa.showInstallPrompt` and `$pwa.install()`. `InstallApp` shows **Install** when the prompt is available, the iPhone steps when the browser is iOS, and generic steps otherwise. It hides itself in standalone mode.

## Kill switch

`@vite-pwa/nuxt` v2 dropped the `selfDestroying` option (it now throws for that strategy), so the switch is ours: with `NUXT_PWA_SELF_DESTROY=true` at build, `pwa.disable` is set (no worker is generated, the client plugin does nothing) and `serverHandlers` serves `server/sw-self-destroy.ts` at `/sw.js`. Browsers that have the old worker fetch it on their next update check; it skips waiting, deletes every cache, unregisters and navigates open windows to their own URL. Checked in a persistent browser profile: one registration and a precache before, none after.

## Known limits

- A page never opened before can't open offline (#235: an offline page that lists what's saved).
- Sharing, calendar files and maps links (#96) are in `docs/code/27-planner.md`, "Take the plan with you". Web push and background sync are Phase 1 (#246).
- iOS shows no install prompt; the steps sheet is the only way.
