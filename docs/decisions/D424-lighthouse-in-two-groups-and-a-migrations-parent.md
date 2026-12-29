## 2026-12-29 — D424: Lighthouse runs in two groups, and a new migration follows the one before it

Two guards, each for Josh to decide in the pull request (#347).

- **Lighthouse (#1188):** `smoke.yml` runs nine groups, not eight.
  - **lighthouse:** the pages anyone can open (27).
  - **lighthouse-trips** (new): the pages of a trip (17: shared plans, bookings, the live day, an album, a flat's card, a hunt, People around, an organiser), after the checks that leave them.
  - **No bar changes, and every page keeps its three runs (D52).** `lighthouse-pages.test.ts` fails a page left out of both halves. The ratings check runs in both groups, so the lists are still measured with a rating in them.
  - **Why:** the one group took 21 to 25 minutes, and good pull requests went red at its limit. By its rule a group past about 20 minutes is split, not given longer (D344).
  - **Cost:** about 4 more billed minutes for each full run (the set-up, twice).
- **Migrations (#1133):** the migration guard also fails a new journal entry that:
  - comes before one the base branch has, or has a number that isn't higher than every one before it;
  - has a snapshot whose `prevId` isn't the id of the snapshot just before it in the journal, or no snapshot.
  - **A chat's reserved migration number is a count, not a name.** The Site chat renumbers a chain's migrations to its merge order (`node scripts/migration-renumber.mjs <tag> <new number>`). Code never names a migration by its number; docs may, and the tool lists them.
  - **Entries already on `develop` are left alone.** 0132 to 0135 come after 0146 there, so the next number is above 0146.
  - **Why:** drizzle-kit makes the next migration from the highest-numbered snapshot, not from the journal's last. When the two differ, the next `db:generate` creates tables again. The guard passed that four times on 28 and 29 December, and once let a wrong parent through (#1182, put right in #1215).
- **Adds to:** D233, D344 and D400 (the groups), D345 (the journal's times), #763 (reserved numbers).
