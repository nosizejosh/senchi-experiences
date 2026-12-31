## 2026-12-26 — The app on the home screen (#980)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| On an iPhone, the planner's own manifest came second and was ignored when the guest tapped through the site; opened fresh, it was right | A page's `useHead` puts its tags after the ones already there once the site is running, and a browser reads the first manifest | Both have the key `manifest`, so one takes the other's place | `keep-on-phone-check.mjs` comes to the planner by a tap (#980); a check that only opens pages by address can't see it |
| A browser check passed or failed by luck | `page.waitForFunction()` with an async test doesn't wait: the promise counts as a yes | `waitFor(() => page.evaluate(async …), ok => ok)` | `fixed-waits.test.ts` fails an async one in `scripts/` (#980) |
