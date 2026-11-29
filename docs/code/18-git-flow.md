# 18 Git flow

Decisions D28 (the flow) and D29 (what runs itself). Sourcetree's git-flow settings match this: production branch `master`, development branch `develop`, prefixes `feature/`, `release/`, `hotfix/`, version tags `v`. Sourcetree is optional since D29.

## Who does what

| Step | Who | How |
| --- | --- | --- |
| Branch, commits, pull request, "Closes #n" | Site chat (Claude Code) | Pushes `feature/<issue>-<name>`, opens the pull request into `develop` |
| Checks | GitHub Actions | Build and unit tests, docs guard, migration guard, smoke test |
| Review and merge | **Josh** | GitHub → the pull request → **Merge pull request** (only merge commits are possible). Or say "merge #n" in the Site chat |
| Database migration | GitHub Actions (`migrate.yml`) | Runs on every change to `develop` that touches migrations or the schema |
| Deploy to staging | Railway | Deploys `develop` once all checks pass ("Wait for CI") |
| Issue closed, branch deleted | GitHub | Automatic on merge |
| Release branch and notes | Site chat | Opens `release/X.Y.Z` → `master` with the version bump and `docs/releases.md` entry |
| Merge the release | **Josh** | Same as any pull request |
| Tag, GitHub release, back-merge into `develop` | GitHub Actions (`release.yml`) | Automatic on merge into `master` |

## One-time set-up (Josh, in the browser)

1. **GitHub secret.** GitHub → the repository → Settings → Secrets and variables → Actions → **New repository secret**. Name `SUPABASE_DATABASE_URL`; value: copy `NUXT_DATABASE_URL` from Railway → the service → Variables. Never paste it anywhere else.
2. **Railway waits for checks.** Railway → the service → Settings → Source → turn on **Wait for CI**.
3. Repository settings (default branch `develop`, merge commits only, delete branches after merge) were set from the Site chat with Josh's approval.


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
- **The description** says "Closes #n" (D26) and lists what changed and how it was verified. A migration needs no manual step: it applies when the pull request merges (D29). It must only add; the migration guard fails anything that drops, renames, retypes or truncates unless Josh adds the label `destructive-migration-approved`.
- **CI must be green:** build and unit tests, docs guard, migration guard, smoke test.

## Releasing

Version numbers: `0.MINOR.PATCH` until go-live (`1.0.0` at public launch). A release that adds features bumps MINOR; a hotfix bumps PATCH.

1. The Site chat branches `release/0.N.0` from `develop`, bumps `version` in `package.json` and `package-lock.json`, adds the release's section to `docs/releases.md` (heading `## 0.N.0 — date — title`), and opens the pull request into `master`.
2. Josh merges it.
3. `release.yml` tags `v0.N.0`, publishes the GitHub release with that section as notes, and merges `master` back into `develop`. If the back-merge conflicts it opens a pull request "Back-merge master into develop" instead.

**Hotfixes:** the same, with `hotfix/0.N.1` branched from `master`. The release workflow tags it and merges it into `develop`.

If a release ever needs re-running (say a step failed): GitHub → Actions → Release → **Run workflow** on `master`. It skips a version that is already tagged.

## Deploys

Railway deploys the branch set in the service's settings, after the checks pass ("Wait for CI"). Until go-live, the single Railway environment is staging and follows `develop` (D28), and `migrate.yml` migrates its database. At go-live a production environment follows `master`, with its own database and its own migration job.
