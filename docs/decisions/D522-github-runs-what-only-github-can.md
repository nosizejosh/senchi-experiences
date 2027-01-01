## 2027-01-01 — D522: GitHub runs the guards once, CI at a chain's tip, and the full smoke test on releases

- **Decision (Josh, #1395, 1 January 2027):** the repository goes private today, with 2,000 free Actions minutes a month, and the spending limit stays at US$0. So every run on GitHub earns its place, and the chats prove the rest on their own machines (D86).
  - **The full smoke test** runs on `release/*` and `hotfix/*`, and with the label `smoke` when Josh asks for it. Not per chain, and not at night: the nightly run, its "this code has passed" mark and its issue are gone.
  - **CI** (lint, build, unit tests) runs on a ready pull request labelled `tip` or `smoke`, and on `release/*` and `hotfix/*`. Never on a push to `develop`: the tip just proved that tree.
  - **The docs guard and the migration guard** are steps of one job (`.github/actions/guards`), the migration guard only when `supabase/` changed. They are CI's first steps; anywhere else they run alone, once, when a pull request is marked ready.
  - **A push runs nothing,** to a draft or after ready. After a fix the pull request is made a draft and marked ready again.
  - **A job that isn't wanted is skipped by its `if`,** which bills nothing. No job runs only to decide.
  - **Migrations** run on `develop` and `master` only when `supabase/` changed. A merge that changes only `seeds/` loads them with the next one, or by hand.
- **The merge gate** (`scripts/merge-gate.mjs`, **All checks passed**) asks any pull request for the guards' pass and a Proof that shows `node scripts/ready.mjs <its number>` green, in the script's own lines; a tip for CI too; the label `smoke` for the full test too. Red says what is missing. Three it treats differently, which #1395 didn't say: a release or hotfix needs no `ready.mjs` lines, since CI and the full test run there; only docs changed needs the guards alone (D68); Dependabot's needs the label `tip`, since nobody ran anything on it here.
- **CI holds no token that can write a label,** because it runs every dependency's code. So a tip that opens a one-way door has the label `one-way-door` already, from being marked ready first; CI fails one that doesn't.
- **Why:** the week of 25 to 31 December ran CI 931 times, the docs guard 1,460 and the migration guard 753, and each full smoke test bills about 155 minutes. The chats had run nearly all of it already before pushing.
- **What this gives up:** a fault that only the running site shows, and that the chat's and the chain's own smoke steps missed, is found on the release, not the next morning. The last nightly run, on 1 January, found three groups red on `develop` (#1400): that is what now waits for the release. And `develop` deploys to staging without CI having run on the merge itself.
- **What it comes to:** about 2,400 minutes a month at December's pace and 3,000 at its busiest week's, not the 1,200 that #1395 worked out from fewer pull requests and releases. The table is in `docs/code/18-git-flow.md`. Under 2,000 it takes about 4 releases a month.
- **Replaces:** D423. **Amends:** D357 (what the one status asks for) and D68 (CI on every push, and on `develop`).
- **Migration:** none.
