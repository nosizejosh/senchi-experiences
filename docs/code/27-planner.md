# 27 Planner: the day against the sky (#111, D40)

The planner is the first piece of "the experience before the experience" (D40). It has three parts; this file covers the first, and grows as the others land.

1. **The day against the sky** (built): `/plan/:theme`.
2. **Shape it** (next): drag a stop to a new time, swap or remove it from a sheet, fill a free gap. Needs the quote API to accept a custom list of stops.
3. **Keep or skip** (after): a deck for building your own day, with a plain list for scanning and assistive technology.

## Files

| File | What it does |
|------|--------------|
| `layers/catalogue/app/pages/plan/[theme].vue` | The page: boarding pass (date, group), the sky timeline, the meter and the talk bar |
| `layers/catalogue/shared/utils/dayLayout.ts` | `layoutDay(stops)`: suggested times for each stop, drives, free gaps and the end of the day. `guessKind()` reads the kind of an unpublished stop from its slug and label |
| `layers/catalogue/shared/utils/planChange.ts` | `parsePlanChange(text, today)`: reads a group size and a date from what the guest typed or said |
| `layers/catalogue/app/composables/usePlanStore.ts` | Keeps the plan (occasion, date, group) in IndexedDB `senchi-planner`, falling back to memory |
| `layers/themes/app/composables/useSpeech.ts` | The mic: Web Speech API (en-GB), only when tapped, hidden where the browser has none |
| `layers/themes/server/api/themes/[slug].get.ts` | Now returns each published stop's `kind` |

## Where the numbers come from

- **Prices and availability:** only `POST /api/plan/quote` (D39, `docs/code/26-quote-engine.md`). The page re-asks whenever the date or group changes (250 ms after the last change) and never adds up prices itself; the total shows only when every stop is priced, otherwise "so far".
- **Times:** `layoutDay` suggests them; partners confirm theirs. Rules: pick-up 07:00 when there is a transfer, about 90 minutes each way, 15 minutes between stops, starts on the half hour, lunch not before 12:00 and dinner not before 18:30, a partner's start times win when they have them, the drive back not before 17:00, free time shown when it is 45 minutes or more, a stay ends the day ("The night by the Volta", check-in not before 14:00). Add-ons take no time.
- **Unpublished stops** have no kind from the catalogue (the theme API shows published products only), so `guessKind` reads "transfer", "lunch", "night" and similar from the slug and label.

## The talk bar

`parsePlanChange` understands group sizes in digits or words ("6 people", "six of us", "make it 8") and dates (today, tomorrow, this or next weekday, "13 March", "the 14th"; a past day of the year rolls to next year). Anything else gets a reply saying what it can change for now. The reply speaks as "I" (D36). Nothing typed or said leaves the browser except the date and group sent to the quote API.

## Privacy and security

`/plan/*` is a public guest page (`docs/code/16-security-baseline.md`). It calls only public APIs, holds nothing on the server and stores no contact details. The saved plan lives in the guest's browser.

## Checks

Unit tests: `tests/unit/catalogue/day-layout.test.ts`, `tests/unit/catalogue/plan-change.test.ts`. Smoke: `/plan/lake-day-out` answers signed out with the boarding pass and no rates, a coming-soon occasion says it can't be planned yet, an unknown one is 404, and the occasion page links to its planner.
