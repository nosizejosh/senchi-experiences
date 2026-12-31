## 2026-12-15 — Claude Code sessions

| Symptom | Cause | Fix |
|---|---|---|
| `npm ci`: "package.json and package-lock.json are not in sync" | CI installs with `--legacy-peer-deps`; the lockfile only matches that | `npm ci --legacy-peer-deps` |
| `gh issue view`: "GraphQL is not available from Claude Code sessions" | The session's GitHub proxy allows REST only | `gh api repos/nosizejosh/senchi-experiences/issues/<n>` |
| `git diff --merge-base origin/develop`: "no merge base found" | The clone is shallow | Diff against the sha the branch was cut from |
| Every pull request appends its decision at the end of `docs/decisions.md`, so the second to merge conflicts there (found merging D136–D139) | Same insertion point | Merge in decision-number order; whoever merges later keeps both entries, in number order |
| Ready pull requests showed no CI runs at all for half an hour (#495, #498, #504, #508) | `develop` moved and each had a merge conflict: GitHub starts no `pull_request` workflow on a conflicted pull request, and says so nowhere | After marking ready, `gh api repos/nosizejosh/senchi-experiences/pulls/<n> --jq .mergeable_state`: `dirty` means merge `develop` in and push |
| Unit tests failed in a shell where the smoke test's variables were loaded (`payouts.test.ts` saw `NUXT_PAYSTACK_API_BASE`, `is-node-server.test.ts` saw `NUXT_NITRO_PRESET`) | Some tests read `process.env` | Run them in a clean environment: `env -i HOME=$HOME PATH=$PATH npm run test:run` |
| Two ready pull requests failed the docs guard on Proof's "Commands run" line and spent a CI run each (#531, #543, #546) | The guard reads the result lines on the label's own line; the body put them on lines under it, and the guard wasn't run locally | Run `node scripts/pr-guard.mjs --body-file body.md …` before marking ready (the fresh-review skill's last step) | The docs guard, now run locally first |
