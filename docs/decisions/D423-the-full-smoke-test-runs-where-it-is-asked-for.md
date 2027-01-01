## 2026-12-29 — D423: The full smoke test runs where it is asked for, on releases and at night

**Replaced by D522 (1 January 2027).**

- **Decision (#1134; Josh said yes on 27 December; he decides the change to the gate in its pull request, #347):** the full smoke test (`smoke.yml`) runs only:
  - on a ready pull request with the label **`smoke`**: the last of a chain, which holds all the others. A push to it runs it again, and a newer push cancels the older run;
  - on every `release/*` and `hotfix/*` pull request that changes more than docs, with no label;
  - at 01:23 GMT on `develop`, unless that code has passed already.
- **Every other ready pull request is answered by CI and the guards.** **All checks passed** goes green when `build-and-test`, `docs-guard` and `migration-guard` have all passed, and says that the full test wasn't asked for. The last of the three to end gives the answer (`scripts/merge-gate.mjs`).
- **Once a full test has started on a commit, it counts.** Taking the label off starts nothing, stops nothing and hides nothing: a group that failed there keeps the status red until a new push. Only docs changed: it never runs, label or not (D68).
- **"This code has passed"** means every file but the docs is the same. A full run that passes leaves an artifact named after its code, kept 90 days, and the night looks for tonight's. A pull request's run tests its branch as merged into `develop`, so after a chain merges with nothing else in between, the night is skipped.
- **A red night opens an issue** labelled `bug`, naming the groups that failed. While that issue is open, the next red nights add to it. The night runs again until this code or newer code passes.
- **No longer run on the merge into `master`:** the release's own pull request ran it on the same code.
- **Why:** the repository goes private on 1 January with 2,000 free minutes a month (D73). A full run billed about 133 minutes on 27 December and 156 on 29 December, after that day's chain and with D424's two new groups (about 6 of those minutes), so 2,000 is about 12 runs. In the week of 22 December there were at least 268.
- **What this gives up:** a pull request can merge with a fault only the running site shows, and be found on the chain's labelled pull request or the next morning. So a chat runs the smoke steps for what it changed on its own machine (`node scripts/smoke-step.mjs`) and says so in Proof, and Lighthouse and axe when guest pages change (D52 is as it was).
- **What it doesn't solve:** CI and the guards still run on every push. In that same week, a busy one, CI ran 751 times at 4 to 6 minutes each and the guards 1,830 times at about a minute each: some 5,500 minutes in seven days. At that pace they use up a month's 2,000 by themselves in about three days.
- **Replaces:** D68's full run on every ready pull request, and on pushes to `master`. The rest of D68 stands. **Adds to:** D357 (the one status), D233.
