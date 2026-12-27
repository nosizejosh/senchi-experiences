## 2026-12-27 — D423: The full smoke test runs once per merge chain, on releases and at night

- **Decision (Josh, 27 Dec, on Site's proposal; #1134):**
  - CI, the docs guard and the migration guard run on every pull request, as before.
  - The full smoke test runs only on a ready pull request labelled `smoke`, on `release/*` and `hotfix/*` (and `master`, as before), and at night (02:23) on `develop`.
  - **All checks passed** answers for a pull request without the label from CI and the guards. With the label it waits for every smoke group, as before. `scripts/merge-gate.mjs` decides, so nothing changes in GitHub's settings.
- **In a chain:** the label goes on the top pull request, the one whose branch holds all the others. The chain is merged once that one is green.
- **A failed smoke group still counts** on the commit it ran on after the label is taken off: put it right or re-run it.
- **At night** it skips when `develop`'s code already passed (on the chain's top, when merging it left exactly its code, or on an earlier night), and when only docs changed since. A red night opens a `bug` issue, "The nightly smoke test failed on develop", or adds a comment to the open one.
- **Why:** a full run bills about 130 minutes (four runs of 27 December: 127, 131, 133 and 133), and the repository goes private on 1 January with 2,000 free minutes a month (D73), about 15 runs. Eleven pull requests in one chain used about 1,400. Every night, without the skipping, would be about 4,000.
- **What it gives up:** a pull request without the label can turn green with a break only the smoke test sees. It is found on the chain's top before anything merges, or that night if it was merged alone. So a pull request merged by itself that changes payments, sign-in, messages or a guest page takes the label, and Proof names the smoke steps the chat ran on its own machine.
- **Replaces:** D68's smoke run on every ready pull request, and D357's "waits for the smoke test" for those without the label. D68's drafts, docs-only rule and cancelled runs stay.
