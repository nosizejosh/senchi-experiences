## 2026-12-25 — D357: A merge waits for one status, All checks passed

**What the status asks for is now D522's (1 January 2027).**

- **Decision (Josh, #881):** a pull request into `develop` can't be merged until the status **All checks passed** is green, with auto-merge offered. A branch rule on GitHub asks for that one name.
  - `scripts/merge-gate.mjs` gives it from the smoke test, `build-and-test`, `docs-guard` and `migration-guard`. CI and the guards answer again whenever they run, so a green one can turn red.
  - A pull request that changes only docs still skips the smoke test (D68); the guards answer for it. A draft has no status.
  - `release.yml` puts the status on its back-merge before pushing it, and opens a pull request from `back-merge/…` if there is a conflict or GitHub refuses the push.
  - The rule covers `develop` first, and `master` after the next release, when `master` holds these workflows.
  - Partner logins move from the admin smoke group to company, so admin stays inside its 25 minutes (#854).
- **Why:** twice in two days a pull request was merged while its smoke test was still running, and `develop` was broken for every other one (#771, #878).
- **Adds to:** D28 and D29 (who merges, and the back-merge), D68 (what runs on what), D233 (the smoke groups).
- **Limit:** GitHub enforces branch rules on a private repository only with GitHub Pro. Without it the status shows and nothing blocks.
- **How to turn it on:** `docs/code/18-git-flow.md`, "Merges wait for the checks".
