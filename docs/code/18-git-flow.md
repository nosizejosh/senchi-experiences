# 18 Git flow

Decisions D28 (the flow) and D29 (what runs itself). Sourcetree's git-flow settings match this: production branch `master`, development branch `develop`, prefixes `feature/`, `release/`, `hotfix/`, version tags `v`. Sourcetree is optional since D29.

## Who does what

| Step | Who | How |
| --- | --- | --- |
| Branch, commits, pull request, "Closes #n" | Site chat (Claude Code) | Pushes `feature/<issue>-<name>`, opens the pull request into `develop` |
| Checks | The chat, then GitHub Actions | `node scripts/ready.mjs` on the chat's machine before ready; on GitHub the docs and migration guards at ready, CI at a chain's tip and on releases, the full smoke test on releases (D522) |
| Review and merge | **Josh** | GitHub (works on the phone) → the pull request → **Merge pull request** (only merge commits are possible). The Site chat cannot merge |
| Database migration | GitHub Actions (`migrate.yml`) | Runs on every change to `develop` that touches `supabase/`, `seeds/` or the seed script |
| Deploy to staging | Railway | Deploys every push to `develop`, after the migration where there is one ("Wait for CI") |
| Issue closed, branch deleted | GitHub | Automatic on merge |
| Release branch and notes | Site chat | Opens `release/X.Y.Z` → `master` with the version bump and `docs/releases.md` entry |
| Merge the release | **Josh** | Same as any pull request |
| Tag, GitHub release, back-merge into `develop` | GitHub Actions (`release.yml`) | Automatic on merge into `master` |

## One-time set-up (Josh, in the browser)

1. **Repository settings.** GitHub → the repository → Settings → General:
   - *Default branch*: switch to `develop` (the ⇄ icon). This makes "Closes #n" close issues when a feature merges.
   - *Pull Requests*: keep **Allow merge commits**; untick **Allow squash merging** and **Allow rebase merging**; tick **Automatically delete head branches**.
2. **Database secret.** Settings → Secrets and variables → Actions → **New repository secret**. Name `SUPABASE_DATABASE_URL`; value: copy `NUXT_DATABASE_URL` from Railway → the service → Variables. Never paste it anywhere else.
   Production's own secret, `PRODUCTION_DATABASE_URL`, is added at go-live (`42-production.md`, step 6, D132); `migrate.yml` uses it only on `master`.
3. **Railway waits for checks.** Railway → the service → Settings → Source → turn on **Wait for CI**.
4. **Finish 0.1.0 and tidy up** (after the pull request that adds the workflows merges):
   - Actions → **Release** → Run workflow. It tags `v0.1.0`, publishes the release and merges `master` into `develop`.
   - Actions → **Branch clean-up** → Run workflow with *dry run* ticked, read the list, then run it again unticked.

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
- **The description** says "Closes #n" (D26) and lists what changed. Its **Proof** section shows that it works (D86): the commands run with their result lines, red-first evidence for any new check, screenshots for UI, and the test-plan sections run on the production build. The docs guard (`scripts/pr-guard.mjs`) fails a ready pull request whose Proof is empty or still the placeholder; docs-only pull requests are exempt. The same guard fails a pull request into `master` that isn't from `release/*` or `hotfix/*`, a ready one whose Test plan sections are empty, and decision numbers that repeat or go backwards (D87). Locally: `node scripts/pr-guard.mjs --body-file body.md --base-sha origin/develop --base develop --head <branch>`. A migration needs no manual step: it applies when the pull request merges (D29). It must only add; the migration guard fails anything that drops, renames, retypes or truncates unless Josh adds the label `destructive-migration-approved`.
- **A second pair of eyes (D89).** A feature or one-way-door pull request gets a fresh review (`.claude/skills/fresh-review`) and a verify run on the production build (`.claude/skills/verify`) before it's marked ready; Proof's "Fresh review" line reports what was found and done. Both run in the Claude session and use no GitHub minutes.
- **What's new (D93, D379).** A pull request that changes something a person can do adds a file of its own, `docs/unreleased/<issue>-<short-title>.md` ([how](../unreleased/README.md)). Two pull requests never touch the same lines, so merging one no longer puts the others in conflict (#799), and files that arrive on `develop` while a release is open stay for the next one. The docs guard checks each file's name, groups and readers. **Test-plan numbers** (`numbers.json`) and the shared docs pages can still conflict; keep to your own block.
- **All checks passed must be green** (below).
- **Drafts first, to save GitHub minutes (D68, D522).** Open the pull request as a draft and push to it freely: that runs nothing. Mark it **Ready for review** once, when `node scripts/ready.mjs <number>` is green and its lines are in Proof.

## Merges wait for the checks (D357, #881)

Twice in two days a pull request was merged while its smoke test was still running, and broke `develop` for all the others (#771, #878). So a merge now waits for one status, **All checks passed**.

- **What it asks (D522),** written in the status and in the log (`scripts/merge-gate.mjs`):

| Pull request | Asked for |
| --- | --- |
| Any | The docs guard's pass, which includes the migration guard when `supabase/` changed; and a **Proof** that shows `node scripts/ready.mjs <its number>` green: the unit suite, lint, `db:generate`, the types, the docs guard and the trial merge, in the script's own words |
| A tip (label `tip`) | That, and CI, which has the guards in it |
| Label `smoke` | That, and the full smoke test |
| `release/*`, `hotfix/*` | CI and the full smoke test. They run what `ready.mjs` does, so Proof needs no such lines |
| Only docs changed | The guards alone |
| Dependabot's | CI, so it needs the label `tip`: nobody ran anything on it here |

- **Yellow** from when CI starts until everything asked for has answered; red says what is missing. What has started on a commit counts: taking a label off hides no failure.
- **No status:** a draft, a pull request pointed at another branch until it is pointed at `develop`, or **a push after ready**, which runs nothing. Make the pull request a draft and mark it ready again (**Convert to draft** is under the reviewers on the right); the guards then answer for the new commit. A tip, a release and a hotfix run again on each push.
- **Put the label `tip` on a draft, then mark it ready.** On one that is ready already, the green from the guards stands until CI has started: wait for the yellow before merging, and keep auto-merge off.
- **Green, "run on an older commit":** Proof's `ready.mjs` lines name another commit than the one that merges. Right for a chain, whose tip the Site chat proved after the merges; anywhere else, run it again.
- **Red for the description or a label:** put it right, then the status's **Details → Re-run jobs**. The guards read the description and the labels as they are now.
- **Red for code:** a fix, pushed as above. A check that failed for a known unsteady reason is re-run, never merged past.
- **Yellow with nothing running:** a check was cancelled or lost its machine. Open the status's **Details** and re-run what didn't finish; it answers.
- **The release's back-merge** is pushed by `release.yml`, not merged in a pull request: it puts the status on its own commit first, since that commit holds what passed on the release's own pull request. If GitHub refuses the push, or there is a conflict, it opens a pull request from `back-merge/…` for the Site chat to finish. Watch the first release after this is turned on.

**Turning it on (Josh, once, when the pull request for #881 and #849 are merged):**

1. GitHub → the repository → **Settings → Rules → Rulesets → New ruleset → New branch ruleset**.
2. Name `Merges wait`, **Enforcement status**: Active. Leave the **Bypass list** empty.
3. **Target branches → Add target → Include by pattern**: `develop`. Add `master` only after the next release: until then `master` holds the old workflows, which never give the status, and an urgent fix would be stuck.
4. Tick **Require status checks to pass**. Under it, **Add checks**, type `All checks passed` and choose it (if it isn't offered, press + to add it as typed). Leave **Require branches to be up to date** unticked: every open pull request would have to be made ready again after each merge. Leave **Restrict deletions** and **Block force pushes** ticked, as they come, and everything else unticked.
5. **Create**.
6. **Settings → General → Pull Requests**: tick **Allow auto-merge**. On a pull request, **Enable auto-merge** then merges it by itself when the status turns green.

**A private repository** has branch rules only with GitHub Pro (GitHub, *About GitHub's plans*, read 25 Dec 2026). If the repository goes private on 1 January on the Free plan, the rule stops applying: the status still shows, and it is back to waiting for it by eye.

To merge in an emergency, set the ruleset to **Disabled**, merge, and set it back.

## What runs on GitHub (D522, #1395)

| When | What runs | Billed |
| --- | --- | --- |
| A push to a draft, or to a pull request that isn't a tip | Nothing | 0 |
| Marked ready, or opened ready | The guards, in one job | 1 |
| The label `tip`, and each push to a ready tip | CI: the guards, then advisories, lint, the build and that it starts, types and unit tests | about 14 (7 while public) |
| `release/*` and `hotfix/*` once ready, and the label **`smoke`** when Josh asks | CI and the full smoke test, about 25 minutes to wait for | about 210 |
| A push to `develop` or `master` | The database migration and the catalogue seeds, only when `supabase/`, `seeds/` or `scripts/seed-catalogue.mjs` changed; on `master`, the release | 2 |

A job that isn't wanted is skipped by its own `if`, which bills nothing. Only docs changed: the full smoke test never runs, and CI stops after the guards (D68). By the clock, only the nightly backup and Monday's security scan run.

- **A chain:** the Site chat proves the tip on its own machine (`.claude/skills/merge-chain`), then labels it `tip`, once, when the order is settled. That branch holds all the others, so CI there tests what `develop` will be.
- **A pull request merged by itself** has had no production build and no `npm audit` unless its chat ran them, since `ready.mjs` runs neither. It is its own tip: label it `tip`.
- **What waits for the release:** a fault only the running site shows, that the chat's own smoke steps and the chain's missed. So leave time between a release's first run and its merge.
- **The label `smoke`**, put on by mistake: Actions → the run → **Cancel**, take the label off, and push again.

## Migrations in a chain (D424, #1133)

Migration numbers must rise in the order the pull requests merge, and each snapshot must come from the one before it; the migration guard fails a pull request where they don't. A number reserved for a chat is only a count. When the order is settled, on each branch, from first to last:

1. Merge the branch before it. In `supabase/migrations/meta/_journal.json`, keep the entries it brings first and this branch's own last, with a later `when`.
2. `node scripts/migration-renumber.mjs <tag> <new number>` moves the `.sql` and its snapshot, changes the journal's tag and `idx`, and lists the docs and tests that say the old number.
3. If the guard says "made from another parent": copy any SQL written by hand, delete this branch's `.sql`, snapshot and journal entry, and run `npm run db:generate` again.
4. `npm run db:generate` then says **No schema changes**, and all the migrations run on an empty database.

## Releasing

Version numbers: `0.MINOR.PATCH` until go-live (`1.0.0` at public launch). A release that adds features bumps MINOR; a hotfix bumps PATCH.

1. The Site chat branches `release/0.N.0` from `develop`, bumps `version` in `package.json` and `package-lock.json`, runs `node scripts/fold-unreleased.mjs "0.N.0 — 4 Jan 2027 — title"`, which moves every file in `docs/unreleased/` into a new section of `docs/releases.md` (D93, D379), tidies that section by hand (the docs guard fails a release that leaves files behind), and opens the pull request into `master`. In the same step it updates [Senchi What We Can Sell Today](https://claude.ai/artifact/1iMiGcNbQUtcxbnUC8vx2q), the one page Senchi Scouts pitch from (what we sell, terms, what the site doesn't do yet), adds a row to its "Changes by release" table, and posts what changed to Growth's section of the Senchi Department Inbox (#289).
2. Josh merges it.
3. `release.yml` tags `v0.N.0`, publishes the GitHub release with that section as notes, and merges `master` back into `develop`. If the back-merge conflicts it opens a pull request "Back-merge master into develop" instead.

**Hotfixes:** the same, with `hotfix/0.N.1` branched from `master`. The release workflow tags it and merges it into `develop`.

If a release ever needs re-running (say a step failed): GitHub → Actions → Release → **Run workflow** on `master`. It skips a version that is already tagged.

## Deploys

Railway deploys the branch set in the service's settings. With "Wait for CI" on it holds a deploy until the workflows on that commit have passed; since D522 the only one on `develop` is the migration, and a commit with none deploys at once, as every release's back-merge always has. So code merged seconds after a migration can start while that migration is still running: staging may answer with errors for a minute or two. After merging a migration, wait for **Migrate database** to go green before the next merge. Until go-live, the single Railway environment is staging and follows `develop` (D28), and `migrate.yml` migrates its database. At go-live a production environment follows `master`, with its own database and its own migration job (#419); the `develop` environment stays as staging for testers (D118, `40-staging.md`).

## GitHub Actions minutes

The repository is private on GitHub Free: **2,000 Actions minutes a month**, reset on the 1st. Public repositories use standard runners free.

**What happened (6 December 2026).** The minutes ran out six days into the month: about 1,810 minutes, of which the smoke test took about 1,480 (154 runs of about 10 minutes, on every push to a pull request and again on every merge). GitHub then stopped starting jobs ("the job was not started because … your spending limit needs to be increased"), so pull requests showed every check failed with no steps. Two things stop with them: the database migration on merge (`migrate.yml`) and Railway's deploys, which wait for the checks (D29). The code was fine; nothing ran.

**Interim (D73).** The repository is public until 1 January 2027, so checks run free. Fork pull requests need approval before their workflows run (Settings → Actions → General). No secrets are in the repository; keys stay in Railway and GitHub secrets.

**A private repository's machine is half the size (#1446).** 2 processors and 8 GB, where a public one's has 4 and 16. Release 0.10.0 was the first to meet it: Node stopped itself at about 2 GB in the build (exit 134), so nothing was tested. Now both workflows give the build 6 GB, and the back office's accessibility gate has two groups of its own, so each group takes 20 minutes or less there. Measured on 2 January 2027 on machines cut down to that size: the build 130 to 170 seconds, CI 13 minutes, the slowest groups (admin, money, guest, the trip pages' Lighthouse) 20 of their 25, and 197 billed for a full run.

**For good (D68, D522).** What runs, and what each costs, is in "What runs on GitHub" above. The spending limit stays at US$0: GitHub never charges, it stops the workflows when the minutes are gone.

**What a month comes to**, from the pace of December 2026 (4 to 31 December, and its busiest week, 25 to 31 December, as if every week were that one):

| | December's pace | Its busiest week's |
| --- | --- | --- |
| Full smoke test, 200 each | 7.6 releases: 1,520 | 4.3 releases: 860 |
| CI at tips and releases, 14 each | 11 and 7.6: 260 | 35 and 4.3: 550 |
| The guards, once when ready | 580 | 1,085 |
| The guards again, for each pull request in a chain | 130 | 400 |
| Migrations and seeds, 2 each | 280 | 515 |
| Backup, security scan, release, AI desk tests | 110 | 110 |
| **Total** | **about 2,900** | **about 3,500** |

Before D522 it was about 16,000 by #1395's count. It is still over 2,000 at either pace, so the number of releases and of pull requests matters: with 4 releases a month, December's pace is about 2,100, with 3 about 1,900; the busiest week's stays at 3,500, mostly guards. A release whose first run fails costs a second one.

**Back to private on 1 January 2027** (a scheduled reminder sends these steps):
1. Actions tab: wait until nothing is running.
2. Settings → General → Danger Zone → **Change visibility** → **Make private**.
3. Settings → Actions → General: leave "Run workflows from fork pull requests" unticked.
4. github.com/settings/billing/usage: Actions close to 0 of 2,000 for January.

**Watch it monthly.** On the 15th, check the usage page: more than 1,000 minutes by then means the month will run out; tell the Site chat. If minutes run out again mid-month, migrations, **the nightly production backup and its alert**, and the security scan stop too, and a label put on a green pull request leaves it green with CI never run. Then: chats run lint, unit tests, the build and the smoke scripts locally and list the results in the pull request; don't merge pull requests that add migrations (they wouldn't reach the database); re-run the checks once minutes are back; and releases wait, since nothing else runs the full smoke test. Paying for extra minutes (about US$0.008 a minute on Linux) or a self-hosted runner are the other ways out.

