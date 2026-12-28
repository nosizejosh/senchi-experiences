# 30 Quality gates: accessibility, Lighthouse and compression (#115, #239, D52, D53)

The smoke test (`.github/workflows/smoke.yml`) checks every guest page in a real browser against the production build: axe and the browser checks in its **guest** group, the back office's gate and the back office, sign-in and concierge browser checks in its **browser** group, Lighthouse in its own **lighthouse** group, each with its own server and database, alongside the other groups (D233, D400). A pull request fails when a page loses accessibility or search basics, or gets much slower.

## What runs

| Step | Tool | Pages | Fails when |
| --- | --- | --- | --- |
| Pages and assets sent compressed | curl | `/`, an occasion, a build file, `/api/health` | A page or build file isn't brotli or gzip when asked, `<html>` has no `lang`, or an API reply is compressed (they stay plain) |
| Accessibility gate | `scripts/axe-check.mjs` (axe-core through `playwright-core` with the runner's Chrome) | Home, Stays door, planner, Saved, privacy, all 11 occasions, a published stay and experience, a shared plan, the live day and family link, and a paid booking's own page (#488, `scripts/booking-page-check.mjs` leaves it with `KEEP_BOOKING=1`); at 390 px and 1280 px | Any WCAG 2.1 A or AA problem axe finds |
| Lint (#85) | `npm run lint` (ESLint 9, `eslint.config.mjs`: Nuxt's recommended TypeScript and Vue rules without formatting, plus the layer boundaries); CI's build-and-test job runs it first | Any error. Warnings may not rise above the ceiling in `package.json` (`--max-warnings`, 84 since 19 Dec 2026): `any`s and loose props kept from the starter, paid down a slice at a time in #262, lowering the ceiling each time. New code adds none |
| Accessibility gate, back office (#471) | `AXE_BACKOFFICE=1 scripts/axe-check.mjs`, signed in as the sys-admin (needs the admin to be an owner of Senchi) | The pages in `scripts/lib/backoffice-pages.mjs` (Senchi's back office, 82Brands' Settings and System pages, a theme, a help article) and one booking, product (from a partner) and partner page; at 390 px and 1280 px, and dark at 1280 px (D303). Then partner mode (#592): `PARTNER_PAGES` (a partner-only organisation's Home, To answer, Trips, Your money, Files, Help and Settings) as its owner, a user the gate makes and removes, for the partner organisation with trips (the trip-companion check keeps one in the same group, `browser`) or else `dodi-world`. A unit test fails an admin page file that isn't listed or skipped with a reason, and partner mode being skipped | Any WCAG 2.1 A or AA problem axe finds; a page that doesn't render as itself in its mode (`backoffice`, or `partner` for partner pages: a refusal, an error, or a redirect to another back-office page, which answers 200 too); no booking, product or partner to open; the partner's owner not made or not signed in |
| What guests download (#1166) | `scripts/guest-scripts.mjs` (`playwright-core`, a phone) | Home, both doors, an occasion, the planner (and one from a shared link) and Saved; a stay's page joins with #1174 | A script that holds back-office text: a settings group's `intro`, or a refusal from a `shared/utils/*Check.ts` file. It also prints each page's files and size, `V=1` lists them |
| Offline gate (#31, #255) | `scripts/offline-check.mjs` (`playwright-core` with the runner's Chrome, service worker on) | The lake day-out planner: change the group offline, reload offline, come back online | The change is lost, any price shows for the changed plan while offline, or it isn't priced again within 10 s of the signal returning |
| Flow checks (#257) | `scripts/flow-check.mjs` (`playwright-core` with the runner's Chrome; counts `showPicker()` calls, since a script can't see the browser's calendar) | The slide-up sheet in both its uses, open, with axe (Tell me on the home and an occasion's page; When and who on the Stays door and a stay's page, #827), the Stays door's cards (first four, the rest on scroll and by **Show all**), the planner's When and the laptop calendar | Any of them needs a second tap before the calendar opens, or the Stays door shows no cards or not all of them. Add a check here when a flow bug gets past the smoke test |
| Types (#771, #985) | `node scripts/type-slips.mjs` after a build (`vue-tsc` at the version in `package.json`, #910); CI's build-and-test job | A name that doesn't exist, a sum on something that isn't a number or a call with the wrong number of arguments; or more type errors in all than `CEILING` in the script (290 since 26 Dec 2026). The ceiling only goes down, lowered by whoever fixes some |
| Lighthouse gate | `lighthouserc.cjs` (Lighthouse CI, three runs per page, mobile profile, judged on the median) | The same pages, and the planner opened from a shared link (`?with=test-kotoka-pickup`, #808) | Performance under 90; accessibility under 95; SEO under 100 on a page meant for search (the planner and Saved are `noindex`, so no SEO score is asked of them); layout shift over 0.1; more than 200 KB of compressed JavaScript on the first page (#827) |

Warnings (shown, not failing): largest paint over 2.5 s, blocking time over 300 ms, best practices under 90. The reports are uploaded as the **lighthouse-reports** artifact on the run.

## Running it yourself

With the production build running on port 3000:

```bash
CHROME_PATH=/usr/bin/google-chrome node scripts/axe-check.mjs
CHROME_PATH=/usr/bin/google-chrome npx lhci autorun --config=./lighthouserc.cjs
```

Run nothing else while Lighthouse runs. A type check beside it took both cores and four planner pages scored 73 to 78 that score 95 alone (retro on #826).

`LHCI_BASE` points Lighthouse elsewhere; `LHCI_EXTRA` adds paths (the smoke test adds the first published stay and experience, and the signed pages its checks leave: `.group-page`, `.live-page`, `.booking-page`). For a booking page locally: `KEEP_BOOKING=1 NODE_ENV=test node scripts/booking-page-check.mjs`, then `LHCI_EXTRA="$(cat .booking-page)"` (and `AXE_EXTRA` the same). Locally the config doesn't find them itself, so a change to product pages needs them named, or the run skips the pages you changed: `LHCI_EXTRA="/stays/test-weekend-cabin /experiences/test-weekend-cabin"`.

**Measure with a phone's font.** Guest body text is the phone's own font (D54), so which line is the largest paint depends on the machine. Set to Roboto, this sandbox gave CI's 3.4 s for a booking's page; with its own font, 0.9 s (#853). Before Lighthouse:

```bash
cat > /tmp/fonts.conf <<'X'
<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig><dir>/usr/share/fonts</dir><cachedir>/tmp/fccache</cachedir>
<match target="pattern"><edit name="family" mode="prepend_first" binding="strong"><string>Roboto</string></edit></match></fontconfig>
X
export FONTCONFIG_FILE=/tmp/fonts.conf   # fc-match system-ui says Roboto
```

## Compression

- Build files are stored brotli and gzip next to the originals (`nitro.compressPublicAssets`) and served compressed to browsers that ask.
- Pages are compressed as they're sent by `server/plugins/compress-html.ts` (brotli quality 5, else gzip): a home page of about 87 KB goes out as about 18 KB. API replies are left alone.
- `vite.build.rollupOptions.output.experimentalMinChunkSize` folds chunks under 20 KB into the ones that use them, so the first page asks for fewer files.

## Keeping guest pages at 90 (#239, D53)

What took every page from 69–87 to 90 or more, and what keeps it there:

| Change | Where | Why it matters |
| --- | --- | --- |
| What every guest page downloads is one file (`guest-chunk.ts`, used in `nuxt.config.ts`) | Rolldown gives a module that several files use a file of its own and ignores Rollup's `experimentalMinChunkSize`: two dozen files of a kilobyte or so on every page. In one file the planner went from 59 scripts to 39 and from 198 to 186 KB (#827). A new module every guest page loads goes in the list: in Chrome's Network tab, a small script that shows on every page is one |
| What guests use sits apart from settings and checks (#1166) | `plannerDefaults.ts`; `photosCheck.ts`, `stayRatesCheck.ts` (name a new one `…Check.ts`); `taxIncluded.ts`; `PARTNER_HOURS_MIN` and `_MAX` written as numbers | The browser gets a shared file's whole used part, for every page that uses any of it. A value read from a settings group as the file loads (`RULES.fields.find(…)`) keeps the whole group in: write the number, and let the group read it. No Nuxt UI component in a guest file, not even `UIcon`: draw the icon as an `<svg>` |
| No module-preload or prefetch hints on guest pages; links prefetch on interaction | `server/plugins/guest-preloads.ts`; `experimental.defaults.nuxtLink.prefetchOn` | On a slow phone connection about 200 KB of scripts at high priority competed with the stylesheet (first paint went from about 2.6 s to 2.0 s), and about 45 prefetched files for pages the guest may never open kept the connection busy for seconds. The scripts still load straight after; a link fetches its page's code when hovered, focused or touched. Staff pages keep the hints |
| Better-Auth client only for signed-in pages | `layers/auth/app/plugins/auth.client.ts`, `middleware/auth.global.ts`, `subscription.global.ts` import `useAuth` dynamically after their guest-page early return | About 40 KB of script off every guest page. Don't call `useAuth()` from a guest page or a global plugin |
| No translation code on guest pages (D58, #259) | `app/backoffice/i18n.ts` installed by `BackofficeShell`; `useSiteLocale()` in `app.vue`; no `@nuxtjs/i18n` | vue-i18n and its messages left every guest page's first script: 125 KB to 105 KB compressed, median score up 1 to 4 points, largest paint 100 to 170 ms sooner. Never use `useI18n()` or `$t()` in a guest file (`docs/code/32-i18n.md`). The smoke test checks guest pages' scripts for vue-i18n |
| Messages precompiled | `i18n/locales/en.json` and `<i18n>` blocks, compiled by `@intlify/unplugin-vue-i18n` with `dropMessageCompiler` (`nuxt.config.ts`) | The vue-i18n message compiler (17 KB) is out of the bundle. Add messages to the JSON file or a component's `<i18n>` block, never as strings passed to `createI18n` |
| English only (D53) | `SITE_LOCALES` in `app/composables/siteLocale.ts` | Each extra language with prefixed addresses tripled the routes the browser builds at start-up |
| Nuxt UI component detection | `ui.experimental.componentDetection` | Styles and theme code only for the 56 components in use: the stylesheet went from 247 KB to 195 KB |
| Plain markup for small UI on guest pages | Occasion page button and booking-mode chip | A Nuxt UI component pulls in its variant engine at hydration |
| Load-when-needed pieces | `LazyInterestSignup hydrate-on-interaction` (the tap is replayed), `LazyAppUpdate` (mounted once the page is idle, `onNuxtReady`), `LazyInstallApp hydrate-on-idle`, `LazyGuestToaster` (at idle, or sooner if a toast comes, so its live region is there before the first message), `LazySaveListSheet` (only when a heart asks for it; it opens itself on mount) | Less work before the page is interactive. Each of these was a chunk fetched and drawn straight after hydration, inside Lighthouse's blocking-time window (#259). `scripts/flow-check.mjs` checks the heart's toast and **Change list** still open the sheet |
| Stays door: first row first; the rest on reach; other photos on reach | `StaysHome.vue` (`shownStays`, a marker watched after the first scroll, **Show all N stays** for keyboards and screen readers), `StayCard.vue` (`primed`) | Nine cards times five photos was most of the door's start-up work. Drawing cards 5 to 9 at idle still put a 130–280 ms task about 3 s in, inside Lighthouse's window: the door scored 86–89 on a CI runner benchmarked at 2,052 (#259). Drawn on reach: main-thread work down about 390 ms and blocking time 100 → 84 ms locally (5 runs), no layout shift. `scripts/flow-check.mjs` checks the first four, scrolling and the button |
| Server-rendered first content | Saved's heading and intro | The largest paint is server-rendered text, not a list drawn later |
| Phone font for body text (D54) | `app/assets/css/main.css` (`html[data-mode='guest']`), `layers/themes/nuxt.config.ts` | Body fonts were the largest files on an occasion page's first paint; headings keep their font |
| Guest pages without Nuxt UI's shell or stylesheet (#243) | `app/app.vue` renders `LazyBackofficeShell` (`<UApp>` plus `app/assets/css/backoffice.css`) only when the layout isn't `guest`; `app/middleware/shell-switch.global.ts` reloads when crossing between the guest site and the back office; guest toasts are `useGuestToast()` and `GuestToaster` | The first script went from 138 KB to 108 KB compressed (no reka-ui, tailwind-merge or toaster) and the stylesheet from 190 KB (23 KB compressed) to 50 KB (10 KB); style work on a phone's first frame halved. Never use Nuxt UI components, `useToast()` or Nuxt UI colour utilities (`bg-primary`, `text-muted`…) in guest files: they'd be unstyled there. Use plain markup, design-system utilities (`bg-ds-…`) or `var(--ui-primary)`. A unit test (`tests/unit/guest/guest-weight.test.ts`) and the smoke test check this |
| Prices and dates without Intl | `layers/catalogue/shared/utils/intlFormat.ts` (`formatDate`, `formatNumber`), used by `formatCedis`, stay dates, trust and the pages | Building the first Intl formatter cost about 50 ms of a stay page's start-up on a phone. Use these instead of `toLocaleString` and `toLocaleDateString` on guest pages |
| Photo viewer on first tap | `PhotoGallery.vue` mounts `LazyPhotoViewer` when a photo is tapped | It drew every photo of the listing into a hidden dialog on load |
| Nuxt UI's locale plugin removed | `nuxt.config.ts` `hooks['app:resolve']` drops `ui-i18n.mjs` | It loaded @vueuse on every page to follow a locale that never changes (D53) |
| Fonts from npm, Latin and upright only | `layers/themes/nuxt.config.ts`, `@fontsource/*` in package.json | Every page inlined 226 @font-face rules, now 78; builds need no network, so local checks match CI |
| Only the faces English text needs (#248) | `layers/themes/build/fontSubsets.ts`, wired in `layers/themes/nuxt.config.ts` (`nitro:init`) | The npm provider ignored `subsets` and inlined each package's Cyrillic, Greek and Vietnamese faces: 78 rules, 30 KB in every page. The filter keeps Latin for every family, Latin Extended for Plus Jakarta Sans (the cedi sign in prices), and the size-matched fallbacks; occasion fonts carry only 600 and 700. Now 26 rules, and pages are about 27% smaller compressed. Adding a font: give it only the weights its text uses |
| Reading sections never hydrate (#248) | `ThemeDetails.vue` (occasion pages: tickets, group size, paying, questions) and `ExperienceDetails.vue` (product pages: included, who runs it, when it runs), each rendered `<Lazy… hydrate-never>` | Drawn on the server and never hydrated; on a throttled phone lake day-out's blocking time fell from about 39 ms to 9. Only for parts that need no JavaScript: links stay plain links, questions are `<details>`. Anything that changes after load (a price in pounds, a heart) stays on the hydrated page |
| Only the theme variables guest utilities use (#259) | `app/assets/css/main.css` imports Tailwind without `theme(static)`; unit test `guest-weight.test.ts` | `theme(static)` wrote Tailwind's whole palette, about 400 variables on `:root`, into every guest page: entry CSS 51.5 KB to 37.8 KB, each page about 3.3 KB smaller with Brotli (13 %). Screenshots of 13 guest pages at phone and laptop size unchanged. Use a palette colour through its utility (`bg-amber-500`) or `var(--color-…)` in a CSS file Tailwind reads; a `var(--color-…)` written only in a script string isn't seen |
| Stylesheets inside the page (#252) | `server/plugins/guest-styles.ts` (Nitro `render:html`, guest pages only) | The main stylesheet was a separate request before the first paint, one more round trip on a phone connection. It and any other stylesheet a guest page links to now go in a `<style data-css=…>`. Nuxt's own markers for component styles it already inlined (`<link rel="stylesheet" … disabled>`, kept so Vite's preload helper doesn't fetch the file again) also get `media="not all"`: Chrome's preload scanner ignores `disabled` and fetched every one at the highest priority. First paint came 200–350 ms sooner on every page measured, with no visual change. Staff pages keep the linked file, which the browser caches between pages. The smoke test checks guest pages have no stylesheet the browser would fetch |

Reading a failure: the smoke log's **Lighthouse numbers per page** step (`scripts/lhci-summary.mjs`) prints each page's three runs (performance, FCP, LCP, TBT, CLS), what its largest paint was, its costliest scripts and main-thread work, its long tasks, and the runner's **machine benchmark**. GitHub's runners vary: the same build scored the stay page 87–90 on one run and 95–96 on another (benchmark about 3,400) on 4 December. A failure on a low benchmark still has to be fixed in the page, but it says where the margin went.

Leave headroom: in CI the same build scores a few points either side of a run in this sandbox, so a page that measures 90–91 here will fail some pull requests. Keep every guest page at about 93 or more locally (`RUNS=3`, median), and watch layout shift on pages that draw content after loading: the Stays door shifted 0.12 until placeholders held the first row (#243).

Pitfalls found on the way: `hydrate-on-visible` drops a tap made before the component hydrates (a heart on the Near you row didn't save), so it isn't used where a first tap matters, and a lazily hydrated `CardRail` showed no dots or arrows until touched, so the rail hydrates normally.

## Fixed on the way

- `<html>` had no `lang` (Lighthouse and axe both failed it): `app/app.vue` sets it from the i18n locale.
- White text at 80–85% opacity on the teal "make it a night" card and the home page's call to action: 4.2:1, now full white.
- The occasion page's "Tell me in your own words" button pointed `aria-controls` at a box that wasn't there yet.
- The privacy page's draft note used Nuxt UI's subtle warning alert (1.7:1); it's a plain note now. The same alert in the back office is #238.

## Check scripts refuse a stale local build (#442, D138)

Every `scripts/*-check.mjs` starts with `requireFreshBuild(baseUrl)` from `scripts/lib/fresh-build.mjs`. Against localhost it compares `.output/nitro.json`'s build date with the newest file under `layers/`, `server/`, `shared/`, `app/` and `seeds/` (docs and tests don't count) and stops with `the build is older than <file>: run npm run build`. A dev server has no `.output`, so it isn't checked. The smoke test's groups set `FRESH_BUILD_SKIP=1`: their build comes from the run's build job, so it always looks older than the checkout, and its commit is checked against the run's when it's unpacked (D233). `FRESH_BUILD_SKIP=1` runs the check anyway. A unit test fails any new `*-check.mjs` that doesn't call it.

**One step of the smoke test, here (#798):** `node scripts/smoke-step.mjs "words from its name"` runs it from `smoke.yml` with the smoke test's env (`--list` names them, `--print` shows the command). What the shell sets wins, except a database that isn't on this machine, which is refused.
