# 18 Git flow

Decision D28. Sourcetree's git-flow settings match this: production branch `master`, development branch `develop`, prefixes `feature/`, `release/`, `hotfix/`, version tags `v`.

## Branches

| Branch | Holds | Created from | Merged into |
| --- | --- | --- | --- |
| `master` | Released code only. Every merge is a release or hotfix, tagged `vX.Y.Z` | — | — |
| `develop` | Finished, reviewed features waiting for the next release | `master` (once) | `master` via `release/*` |
| `feature/<issue>-<short-name>` | One issue's work, e.g. `feature/80-page-titles` | `develop` | `develop` |
| `release/X.Y.Z` | Freezing a release: version bump, docs, last fixes only | `develop` | `master` (tag `vX.Y.Z`) and back into `develop` |
| `hotfix/X.Y.Z` | An urgent fix to what's released (security, outage) | `master` | `master` (tag) and `develop` |

## Commits

- **Small and single-purpose.** One logical change per commit: "CI: run on develop", "Audit log: sortable table", not "various fixes".
- **The message says what and why**, imperative, under about 72 characters, with a body when the reason isn't obvious. Name the decision (`D28`) or issue (`#80`) where it helps.
- **Each commit builds and passes the unit tests on its own,** so history can be bisected.
- **Docs travel with the change** (CLAUDE.md rule 10): the doc update is its own commit in the same branch.

## Pull requests

- **Feature pull requests target `develop`**; release and hotfix pull requests target `master`.
- **Merge with "Create a merge commit". Never squash or rebase-merge.** The micro commits are the history, and merge commits mark where each feature landed.
- **The description** says "Closes #n" (D26), lists what changed and how it was verified, and, if it adds a migration, says `npm run db:migrate` must run against Supabase **before** merging (rule 6).
- **CI must be green:** build and unit tests, docs guard, smoke test.

## Releasing

Version numbers: `0.MINOR.PATCH` until go-live (`1.0.0` at public launch). A release that adds features bumps MINOR; a hotfix bumps PATCH.

1. Sourcetree → Git-flow → **Start New Release** `0.N.0` (branches from `develop`).
2. Bump `version` in `package.json`, add the release's entry to `docs/releases.md`, and push the branch.
3. Open a pull request `release/0.N.0` → `master` and merge it with a merge commit.
4. Tag `v0.N.0` on `master`, then merge `master` back into `develop`. Sourcetree's **Finish Release** does the tag and back-merge locally; push `master`, `develop` and the tag.

**Hotfixes:** Git-flow → Start New Hotfix `0.N.1` from `master`, fix, pull request to `master`, then Finish Hotfix (tags it and merges it into `develop`).

## Deploys

Railway deploys the branch set in the service's settings. Until go-live, the single Railway environment is staging. See D28 for which branch it follows; at go-live a production environment follows `master`.
