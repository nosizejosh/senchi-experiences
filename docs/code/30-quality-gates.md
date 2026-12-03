# 30 Quality gates: accessibility, Lighthouse and compression (#115, D52)

The smoke test (`.github/workflows/smoke.yml`) checks every guest page in a real browser against the production build after the other smoke checks. A pull request fails when a page loses accessibility or search basics, or gets much slower.

## What runs

| Step | Tool | Pages | Fails when |
| --- | --- | --- | --- |
| Pages and assets sent compressed | curl | `/`, an occasion, a build file, `/api/health` | A page or build file isn't brotli or gzip when asked, `<html>` has no `lang`, or an API reply is compressed (they stay plain) |
| Accessibility gate | `scripts/axe-check.mjs` (axe-core through `playwright-core` with the runner's Chrome) | Home, Stays door, planner, Saved, privacy, all 11 occasions, a published stay and experience; at 390 px and 1280 px | Any WCAG 2.1 A or AA problem axe finds |
| Lighthouse gate | `lighthouserc.cjs` (Lighthouse CI, one run per page, mobile profile) | The same pages | Accessibility under 95; SEO under 100 on a page meant for search (the planner and Saved are `noindex`, so no SEO score is asked of them); performance under 65; layout shift over 0.1 |

Warnings (shown, not failing): performance under 90, JavaScript over 200 KB, largest paint over 2.5 s, blocking time over 300 ms, best practices under 90. The reports are uploaded as the **lighthouse-reports** artifact on the run.

## Running it yourself

With the production build running on port 3000:

```bash
CHROME_PATH=/usr/bin/google-chrome node scripts/axe-check.mjs
CHROME_PATH=/usr/bin/google-chrome npx lhci autorun --config=./lighthouserc.cjs
```

`LHCI_BASE` points Lighthouse elsewhere; `LHCI_EXTRA` adds paths (the smoke test adds the first published stay and experience).

## Compression

- Build files are stored brotli and gzip next to the originals (`nitro.compressPublicAssets`) and served compressed to browsers that ask.
- Pages are compressed as they're sent by `server/plugins/compress-html.ts` (brotli quality 5, else gzip): a home page of about 87 KB goes out as about 18 KB. API replies are left alone.
- `vite.build.rollupOptions.output.experimentalMinChunkSize` folds chunks under 20 KB into the ones that use them, so the first page asks for fewer files.

## Where performance stands

Measured on the production build in this environment, one run each (December 2026): accessibility 100 and SEO 100 on every indexable page; performance 69–87 on the home page, doors and occasions, 84–90 on the planner. The causes and the plan to reach 90 are in #239. When every page is at 90 on three runs, the floor in `lighthouserc.cjs` goes to 0.9 and D52 says so.

## Fixed on the way

- `<html>` had no `lang` (Lighthouse and axe both failed it): `app/app.vue` sets it from the i18n locale.
- White text at 80–85% opacity on the teal "make it a night" card and the home page's call to action: 4.2:1, now full white.
- The occasion page's "Tell me in your own words" button pointed `aria-controls` at a box that wasn't there yet.
- The privacy page's draft note used Nuxt UI's subtle warning alert (1.7:1); it's a plain note now. The same alert in the back office is #238.
