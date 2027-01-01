---
name: merge-chain
description: The Site chat's chain; whichever chat is asked becomes the Site chat, nothing is named first. When Josh says a batch is done, survey the open pull requests, merge them into one order without conflicts, renumber migrations to that order (D424), verify the tip, push, write the note on every pull request, label the tip, give Josh the order and the next batch's start prompts. Use it for "all chats done", "merge order", "chain", "new batch".
---

# The merge chain (Site chat)

Many chats build in parallel on branches cut from `develop`. Josh merges one at a time on GitHub, so the Site chat makes them mergeable in one order: each branch ends up containing `develop` and every branch before it, and the tip is verified once for all. Status lives on GitHub (D26); this skill is the procedure, `scripts/chain/` the tools.

## 1. Survey

```bash
git fetch origin develop
gh api "repos/nosizejosh/<repo>/pulls?state=open&per_page=100" --jq '.[] | "\(.number)\t\(.draft)\t\(.base.ref)\t\(.head.ref)\t\(.title)"'
```

For each: base (a pull request stacked on another merges after it), size (`git diff --name-only origin/develop...origin/<branch> | wc -l`), migrations (`supabase/migrations/*.sql` in that diff), and which layer it touches most. Leave out: drafts whose Proof is empty or that wait on Josh (say so in the reply), Dependabot unless Josh asked, anything into `master`.

## 2. Order

Small chores first, then features by size, a stacked branch right after its base, the layer most chats touched (`layers/field`, `layers/rules`) last, and a pull request that restructures shared files (a list, the learnings layout) at the very end so it absorbs the rest. Write the order to a file, one branch a line.

## 3. Chain

```bash
export LOCAL=""                      # branches whose local head to keep (after you fixed one by hand)
scripts/chain/chainmig2.sh origin/develop $(cat ORDER.txt)
```

It merges each branch into the next, resolves the known clashes (both sides kept in the learnings and What's new lists, the one-a-line lists, the privacy version re-hashed), regenerates a branch's own migrations on the merged meta so numbers follow the merge order (D424) and keeps the journal's `when` increasing. When it stops with `REAL conflicts in <branch>: <files>`, resolve those by hand, keeping both chats' work (never one side wholesale unless the other is a merge artefact), `git add`, then finish that branch's migration step the way the script does and commit, add the branch to `LOCAL`, and run the script again from that branch with the rest of the order.

Clashes that come back every chain, and their answers:
- Two chats counted the same thing (playbooks, measured rules, atlas kinds): neither count is right, the union is; let the unit test say the true number (`rulebook.test.ts`, `measures.test.ts`) and set the check and the test plan to it.
- Two chats took the same feature-map id or test-plan letter: the first keeps it, the later gets the next free one (`docs/feature-map.md` ids; `docs/test-plans/<area>.md` sections and `numbers.json`, then `node scripts/test-plan-numbers.mjs`).
- Two chats exported the same name (`auto-import-names.test.ts`): rename the newer.
- A merge dropped an import or kept two copies of a line: `node scripts/type-slips.mjs` and the build find them.
- A check named a migration by its number: rename to the renumbered file (a number is a count, D424).

## 4. Verify the tip

All of it, every chain: GitHub runs CI on the tip alone and the full smoke test only on the release (D522), so a fault in the running site that this misses waits for that:

```bash
npm ci --legacy-peer-deps
env -i PATH=$PATH HOME=$HOME npm run test:run          # every test green, no exceptions
npm run lint                                           # 0 errors, warnings under the ceiling
npx nuxt prepare && node scripts/type-slips.mjs        # at or under the ceiling
npm audit --omit=dev --audit-level=high
psql "$NUXT_DATABASE_URL" -c "drop schema if exists drizzle cascade; drop schema public cascade; create schema public;" && npm run db:migrate
npx drizzle-kit generate --config ./server/database/drizzle.config.ts --name drift_check   # must say "No schema changes"
node scripts/migration-journal-guard.mjs origin/develop HEAD <tip branch>
npm run build
```

Then, on that build with CI's stand-in environment (read `.github/workflows/smoke.yml` for the `NUXT_*_TEST_BASE` and stand-in keys a check needs), **every check the batch changed or added** (`git diff --name-only origin/develop...HEAD -- scripts | grep check.mjs`) plus the checks of the areas it touched: `NODE_ENV=test node scripts/<name>-check.mjs http://localhost:3000` with `SERVER_LOG=server.log` and `FRESH_BUILD_SKIP=1`; a check that says "stop the server" starts its own. Sign-in is rate limited: a minute between checks that sign in. Guest UI changed: `scripts/axe-check.mjs`; back office UI: `scripts/ui-sweep.mjs <admin email> <password>` at phone and laptop. A check that is red only because of the clock (midnight, month end, before 05:00) is a bug in the check: file it (#1051, #1387), say so, don't block.

A fix made at the tip for a cross-pull-request clash goes on the branch whose work it belongs to when it is the last one, or on the tip; never leave the tip's own work carrying the chain's fixes if the tip may be held back (a one-way door, a destructive migration).

## 5. Push, note, label

A push runs nothing (D522), and the status stays on the commit before it. So make each pull request a draft (`POST /repos/{owner}/{repo}/pulls/{n}/ccr/convert_to_draft`), push, write the notes, then mark it ready again: the guards answer once for the commit that merges, a minute each. One stacked on another pull request is pointed at `develop` before that, or no check starts.

```bash
git push origin $(cat ORDER.txt)
```

On every pull request body append `## Merge chain (<date>)`: its position and the ones before it, what the merge changed in it (a renumbered migration, a count, a re-lettered section), and the tip's verification lines with counts. Label the tip `tip` **while it is a draft**, then mark it ready: CI runs on it, about 7 minutes, and the chain merges when it is green. Labelled after ready, it stands green on the guards alone until CI starts. CI can't put the label `one-way-door` on, so a tip that opens a door gets it by hand if it was never ready before. The label `smoke` in place of `tip` adds the full smoke test, 155 minutes of the month's 2,000: only when Josh asks. Mark drafts ready only when their Proof is filled and their checks ran here. Then the order to Josh as a table, the attention items (a one-way door to review; **wait for Migrate database to go green** after each pull request with a migration, since the next one's deploy isn't held for it; **run Migrate database** at the end when `seeds/` or `scripts/seed-catalogue.mjs` changed and no migration came after; what was left out and why), and the next batch.

## 6. Next batch

Open issues without `later`/`epic` that no running chat holds; group into chats of one area each, Sonnet for chores and bugs, Opus for features and hard bugs; **reserve numbers in the start prompt** (#763): decisions from the next free D (check `docs/decisions/` and the other departments' reservations), migrations as counts, code pages from the next free number. Save the prompts in the project (`claude/site-batch-<date>-start-prompts.md`) and send the file. After Josh merges a chain: open the release (`release/X.Y.Z` → `master`, version bump, `node scripts/fold-unreleased.mjs "<version> — <date> — <title>"`, an intro and Known gaps in `docs/releases.md`).

## Never

Merge, tag or change repository settings (Josh's clicks). Open or print `.env`. Lower a bar, skip a check or add a retry to get green (D52). Resolve a conflict by taking one side when both chats added work. Push a branch you did not verify at its tip.
