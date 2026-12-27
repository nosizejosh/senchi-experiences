# 18 Git flow

Decisions D28 (the flow) and D29 (what runs itself). Sourcetree's git-flow settings match this: production branch `master`, development branch `develop`, prefixes `feature/`, `release/`, `hotfix/`, version tags `v`. Sourcetree is optional since D29.

## Who does what

| Step | Who | How |
| --- | --- | --- |
| Branch, commits, pull request, "Closes #n" | Site chat (Claude Code) | Pushes `feature/<issue>-<name>`, opens the pull request into `develop` |
| Checks | GitHub Actions | Build and unit tests, docs guard, migration guard, smoke test (pull requests labelled `smoke`, releases, and nightly on `develop`, D423) |
| Review and merge | **Josh** | GitHub (works on the phone) → the pull request → **Merge pull request** (only merge commits are possible). The Site chat cannot merge |
| Database migration | GitHub Actions (`migrate.yml`) | Runs on every change to `develop` that touches migrations or the schema |
| Deploy to staging | Railway | Deploys `develop` once all checks pass ("Wait for CI") |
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
- **CI must be green:** build and unit tests, docs guard, migration guard, and the smoke test where it is asked for (D423, below).
- **Drafts first, to save GitHub minutes (D68).** Open the pull request as a draft while still pushing; mark it **Ready for review** when it's done. The smoke test (about 25 minutes) never runs on a draft. A newer push cancels the run it replaces. Josh merges only once **All checks passed** is green (below).

## The smoke test runs once per chain (D423, #1134)

A full run bills about 130 minutes, so it runs:

| When | What asks for it |
|---|---|
| On a merge chain | The label `smoke` on the **top** pull request, whose branch holds all the others. Merge the chain, lowest first, once it is green |
| On a pull request merged by itself | The label, when it changes payments, sign-in, messages or a guest page |
| On `release/*` and `hotfix/*`, and on `master` after the merge | Nothing; always |
| On `develop`, at 02:23 | Nothing; it skips a night when the same code already passed, or only docs changed since |

**To ask for it:** open the pull request → **Labels** (on the right) → `smoke`. It starts at once if the pull request is ready, or when it is marked ready. Taking the label off stops it; a group that had already failed on that commit still keeps the status red.

**A red night** opens an issue, "The nightly smoke test failed on develop", with the groups that failed and the last merges, or adds a comment to the one that is open. The next batch fixes it first.

**Every other pull request** turns green on CI and the guards alone, in about six minutes. Its Proof names the smoke steps the chat ran on its own machine.

## Merges wait for the checks (D357, #881)

Twice in two days a pull request was merged while its smoke test was still running, and broke `develop` for all the others (#771, #878). So a merge now waits for one status, **All checks passed**.

- **Who says it:** `scripts/merge-gate.mjs`: yellow when a pull request is marked ready, then green or red once `build-and-test`, `docs-guard`, `migration-guard` and, where it is asked for, the smoke test have all answered. Red says which one. CI and the guards answer again each time they run, so emptying the Proof or taking off a label turns a green one red, and putting it right turns it back. One name for everything: a new smoke group is waited for by itself, and a new workflow is added in that script, never in GitHub's settings.
- **Only docs changed:** the guards answer for it in about a minute; the smoke test and CI don't run (D68).
- **No status yet:** a draft; a pull request pointed at another branch until it is pointed at `develop` (push, or close and reopen it); and those that were already open when this was turned on (the same).
- **After a red check:** push a fix, or **Re-run failed jobs** on the smoke test; the last job then answers again. A check that failed for a known unsteady reason is re-run, never merged past.
- **The release's back-merge** is pushed by `release.yml`, not merged in a pull request: it puts the status on its own commit first, since that commit holds what passed on `master`. If GitHub refuses the push, or there is a conflict, it opens a pull request from `back-merge/…` for the Site chat to finish. Watch the first release after this is turned on.

**Turning it on (Josh, once, when the pull request for #881 and #849 are merged):**

1. GitHub → the repository → **Settings → Rules → Rulesets → New ruleset → New branch ruleset**.
2. Name `Merges wait`, **Enforcement status**: Active. Leave the **Bypass list** empty.
3. **Target branches → Add target → Include by pattern**: `develop`. Add `master` only after the next release: until then `master` holds the old workflows, which never give the status, and an urgent fix would be stuck.
4. Tick **Require status checks to pass**. Under it, **Add checks**, type `All checks passed` and choose it (if it isn't offered, press + to add it as typed). Leave **Require branches to be up to date** unticked: it would run the smoke test again on every open pull request after each merge. Leave **Restrict deletions** and **Block force pushes** ticked, as they come, and everything else unticked.
5. **Create**.
6. **Settings → General → Pull Requests**: tick **Allow auto-merge**. On a pull request, **Enable auto-merge** then merges it by itself when the status turns green.

**A private repository** has branch rules only with GitHub Pro (GitHub, *About GitHub's plans*, read 25 Dec 2026). If the repository goes private on 1 January on the Free plan, the rule stops applying: the status still shows, and it is back to waiting for it by eye.

To merge in an emergency, set the ruleset to **Disabled**, merge, and set it back.

## Releasing

Version numbers: `0.MINOR.PATCH` until go-live (`1.0.0` at public launch). A release that adds features bumps MINOR; a hotfix bumps PATCH.

1. The Site chat branches `release/0.N.0` from `develop`, bumps `version` in `package.json` and `package-lock.json`, runs `node scripts/fold-unreleased.mjs "0.N.0 — 4 Jan 2027 — title"`, which moves every file in `docs/unreleased/` into a new section of `docs/releases.md` (D93, D379), tidies that section by hand (the docs guard fails a release that leaves files behind), and opens the pull request into `master`. In the same step it updates [Senchi What We Can Sell Today](https://claude.ai/artifact/1iMiGcNbQUtcxbnUC8vx2q), the one page Senchi Scouts pitch from (what we sell, terms, what the site doesn't do yet), adds a row to its "Changes by release" table, and posts what changed to Growth's section of the Senchi Department Inbox (#289).
2. Josh merges it.
3. `release.yml` tags `v0.N.0`, publishes the GitHub release with that section as notes, and merges `master` back into `develop`. If the back-merge conflicts it opens a pull request "Back-merge master into develop" instead.

**Hotfixes:** the same, with `hotfix/0.N.1` branched from `master`. The release workflow tags it and merges it into `develop`.

If a release ever needs re-running (say a step failed): GitHub → Actions → Release → **Run workflow** on `master`. It skips a version that is already tagged.

## Deploys

Railway deploys the branch set in the service's settings, after the checks pass ("Wait for CI"). Until go-live, the single Railway environment is staging and follows `develop` (D28), and `migrate.yml` migrates its database. At go-live a production environment follows `master`, with its own database and its own migration job (#419); the `develop` environment stays as staging for testers (D118, `40-staging.md`).

## GitHub Actions minutes

The repository is private on GitHub Free: **2,000 Actions minutes a month**, reset on the 1st. Public repositories use standard runners free.

**What happened (6 December 2026).** The minutes ran out six days into the month: about 1,810 minutes, of which the smoke test took about 1,480 (154 runs of about 10 minutes, on every push to a pull request and again on every merge). GitHub then stopped starting jobs ("the job was not started because … your spending limit needs to be increased"), so pull requests showed every check failed with no steps. Two things stop with them: the database migration on merge (`migrate.yml`) and Railway's deploys, which wait for the checks (D29). The code was fine; nothing ran.

**Interim (D73).** The repository is public until 1 January 2027, so checks run free. Fork pull requests need approval before their workflows run (Settings → Actions → General). No secrets are in the repository; keys stay in Railway and GitHub secrets.

**For good (D68, D423).** A newer push cancels the run it replaces, and nothing but the docs and migration guards and CI runs on a draft. The full smoke test, about 130 minutes a run by December's eight groups, runs once per chain, on releases, and on nights when `develop` has code no run has passed. Fifteen full runs are a month's free minutes.

**Back to private on 1 January 2027** (a scheduled reminder sends these steps):
1. Actions tab: wait until nothing is running.
2. Settings → General → Danger Zone → **Change visibility** → **Make private**.
3. Settings → Actions → General: leave "Run workflows from fork pull requests" unticked.
4. github.com/settings/billing/usage: Actions close to 0 of 2,000 for January.

**Watch it monthly.** On the 15th, check the usage page: more than 1,000 minutes by then means the month will run out; tell the Site chat. If minutes run out again mid-month: chats run lint, unit tests, the build and the smoke scripts locally and list the results in the pull request; don't merge pull requests that add migrations (they wouldn't reach the database); re-run the checks once minutes are back. Paying for extra minutes (about US$0.008 a minute on Linux) or a self-hosted runner are the other ways out.

