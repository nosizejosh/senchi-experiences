## 2026-12-29 — D424: The Lighthouse and company groups are split, and a new migration follows the one before it

Two gates and a guard, each for Josh to decide in the pull request (#347).

- **Lighthouse (#1188):** two groups, side by side. With `rules`, below, `smoke.yml` runs ten, not eight.
  - **lighthouse:** the pages anyone can open (27).
  - **lighthouse-trips** (new): the pages of a trip (19 today: shared plans, bookings, the live day, an album, a flat's card, a hunt, People around, an organiser), after the checks that leave them.
  - **No bar changes, and every page keeps its three runs (D52).** `lighthouse-pages.test.ts` fails a page left out of both halves. The ratings check runs in both groups, so the lists are still measured with a rating in them. They hold a few test products fewer than before: the trip, organiser and People around checks, which put those on sale, now run only beside the trip pages.
  - **Why:** the one group took 21 to 25 minutes, and good pull requests went red at its limit. By its rule a group past about 20 minutes is split, not given longer (D344).
  - **Cost:** about 4 more billed minutes for each full run (the set-up, twice).
- **Rules (#1257):** a new group, **rules**, takes eight steps out of **company**: the rulebook, its measures, playbooks, approvals, costs and cash, the control room, the risks, and refunds with no clear answer. No check changes.
  - **Why:** the 29 December chain added six minutes of rulebook checks to company, and it was then cancelled at its 25 minutes on every full run.
  - **Cost:** about 2 more billed minutes for each full run.
- **Migrations (#1133):** the migration guard also fails a new journal entry that:
  - comes before one the base branch has, or has a number that isn't higher than every one before it;
  - has an `idx` that isn't its number: drizzle-kit names the next file from the last `idx`, and would write over one that is there;
  - has a snapshot whose `prevId` isn't the id of the snapshot just before it in the journal, or no snapshot.
  - **A chat's reserved migration number is a count, not a name.** The Site chat renumbers a chain's migrations to its merge order (`node scripts/migration-renumber.mjs <tag> <new number>`). New code never names a migration by its number; docs may, and the tool lists every line that does.
  - **Entries already on `develop` are left alone.** Some old ones are out of order there (0132 to 0135 come after 0146), and staging has run them. A release brings them to `master`, so its order is held to `develop`; its times are still held to `master`.
  - **Why:** drizzle-kit makes the next migration from the highest-numbered snapshot, not from the journal's last. When the two differ, the next `db:generate` creates tables again. The guard passed that four times on 28 and 29 December, and once let a wrong parent through (#1182, put right in #1215).
- **Adds to:** D233, D344 and D400 (the groups), D345 (the journal's times), #763 (reserved numbers).
