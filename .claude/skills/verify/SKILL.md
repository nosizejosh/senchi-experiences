---
name: verify
description: Run the production build locally, sign in as each role, walk the changed flow and take phone and laptop screenshots for the pull request's Proof. Use before marking a feature or one-way-door pull request ready (D89). Skip for chores and docs-only pull requests.
---

# Verify a change on the production build (D86, D89)

Proof comes from the real server, not from reading the code. This skill reuses what the smoke test already does; it adds no scripts of its own. Run only what covers the change (CLAUDE.md, Working efficiently).

## 1. A database like CI's

The session has Postgres 16. Once per session:

```bash
service postgresql start
su postgres -c "psql -qc \"alter user postgres password 'postgres'\""; su postgres -c "createdb senchi" || true
for r in anon authenticated service_role; do PGPASSWORD=postgres psql -h localhost -U postgres -d senchi -qc "create role $r" 2>/dev/null; done
```

The smoke test's settings, as `export` lines to source in each shell: `node scripts/smoke-step.mjs --env > /tmp/smoke.env`. Both `env:` blocks of `.github/workflows/smoke.yml` are in it, the workflow's and the `smoke` job's: without the brand's name no text can be sent, and `group-check.mjs` fails ten lines for no reason (#1149). They are test values only; never use or print a real `.env`. Then:

```bash
npm run db:migrate && NODE_ENV=test node scripts/seed-catalogue.mjs
npm run build
NODE_ENV=production nohup node .output/server/index.mjs > server.log 2>&1 &
echo $! > server.pid
for i in $(seq 1 30); do curl -sf localhost:3000/api/health && break; sleep 2; done
```

Then make the admin an owner of Senchi, as the smoke step "The admin owns Senchi Retreat, as on staging" does (`node scripts/smoke-step.mjs "The admin owns Senchi"`): without it `activity-check.mjs` fails with nothing wrong (#1095).

Walk by hand in one database and run the check scripts in another (`NUXT_DATABASE_URL` points the server and `smoke-step.mjs` at it, psql lines and all, #1278): paid bookings left by a walk change the payout, report and retention checks' totals, which then fail for no reason (#811). A check stopped half way (a time limit, Ctrl+C) leaves the admin's two-step sign-in on and its settings changed, so later checks fail with 403s: start again on a fresh database (#1089).

**Red first across builds:** never rebuild under a running server: it loads parts of `.output` as they are first used, so it ends up half old and half new (#777's first red run). Copy each build out (`cp -r .output /tmp/builds/<name>`) and start the server from the copy.

**One server at a time on a database.** Two share its job queue, so the good build quietly settles the broken one's payments and a red line passes (#1100: the floor's own lines were green with the floor taken out). `$!` of a subshell isn't the server: before each run, `pgrep -af server/index.mjs` shows exactly one, from the build you mean.

**Red and green side by side:** `unshare -n` gives a second server and its stand-ins their own ports (bring `lo` up in it first), with Postgres reached by its socket and a second database. `guest-data-check.mjs` needs the server started in the checkout, where it looks for stored files: a build copied to `/tmp/builds` fails two of its lines.

A schema change: also migrate a second, empty database from zero (CLAUDE.md rule 6).

## 2. Run the checks for the area

Pick from the smoke test's steps; each script takes the base URL. Wait 11 s between sign-in-heavy scripts (rate limit, #126): two run back to back get a 429, which can look like "Booking opens in February 2027" (#1061). `group-check.mjs` a second time needs the server restarted: a number gets three codes an hour, kept in its memory (#1149). `tax-check.mjs` takes longer than 4 minutes on two cores: give it 9 (#1214). The step "Ratings only from guests" keeps F2 rated for the gates, so run again on the same database it fails two lines about the stays list: `delete from trip_rating` for `senchi-f2` first (#1098).

| Area | Run |
| --- | --- |
| Bookings, holds | `NODE_ENV=test node scripts/booking-check.mjs http://localhost:3000` |
| Payments, refunds | `NODE_ENV=test node scripts/payment-check.mjs http://localhost:3000` |
| Two-step sign-in, money routes | `NODE_ENV=test node scripts/two-factor-check.mjs http://localhost:3000` |
| Test Lab | `NODE_ENV=test node scripts/test-lab-check.mjs http://localhost:3000` |
| Tenants, RLS, API access | `rls-cross-tenant.mjs`, `api-cross-tenant.mjs` |
| Guest flows | `node scripts/flow-check.mjs`, `node scripts/offline-check.mjs` (planner; scout mode alone: `--only=scout`) |
| Guest UI (speed, accessibility) | `node scripts/axe-check.mjs http://localhost:3000` and `npx lhci autorun` (`docs/code/30-quality-gates.md`) |
| The back office's axe gate | `AXE_BACKOFFICE=1 node scripts/axe-check.mjs http://localhost:3000` (`light` or `dark` for one half), after the smoke steps "The admin owns Senchi Retreat" and "A paid booking's own page" (without them: "no booking to open"). About 20 minutes on two cores: start it in the background (#1149) |
| Any step of the smoke test | `node scripts/smoke-step.mjs "words from its name"` (`--list` names them all, `--print` shows what runs). It brings the smoke test's env, and what this shell sets wins |
| One smoke line | Copy it from `--print "Smoke checks"` with its `check` and `nogrep` helpers |

Run every check script that calls the route or function you changed (`grep -l` in `scripts/`), not the ones that come to mind (#973: `weather-shares-check.mjs` moves a booking and wasn't run; it would have failed in CI).

Run nothing else beside Lighthouse: a lint or a unit run beside it took pages from 100 to 85 (#972).

**Red first is for each new step, on a scene of its own.** The first step for #999 passed on the old build too, because the booking it used already had a goodwill on it (#1061).

**Red first for a chain** of branches: run the next branch's checks on the build of the branch below it. One build each, and every check is seen failing.

Let a check finish: one that is killed leaves its bookings behind, the next runs can fail on them, and a failed forecast is remembered for 30 minutes. If one was killed, start again on a new database (#817). The rows it left also fail two of `guest-data-check`'s audit lines (#956).

Paste each script's last line ("All booking checks passed", counts) into Proof.

## 3. Sign in as each role and walk the changed flow

| Role | How |
| --- | --- |
| Guest | Signed out |
| Sys-admin | `admin@example.com` with the smoke test's `NUXT_SUPER_ADMIN_INITIAL_PASSWORD` |
| Host owner or member | Create a user as the smoke test does (`/api/auth/admin/create-user`, then `email_verified`), and add a `member` row for `senchi` with the role |
| Partner | The same, with a member row for a partner organisation (e.g. `dodi-world`) |
| Tester | `test-lab-check.mjs` creates one; or System → Test Lab → Add a tester |

Walk the pages the change touches, and take the screenshots with the existing sweep at both sizes:

```bash
PAGES=/plan/lake-day-out,/booking/... SHOTS=/tmp/verify node scripts/ui-sweep.mjs                 # signed out, laptop
VP=phone PAGES=/admin/senchi/catalogue SHOTS=/tmp/verify node scripts/ui-sweep.mjs <email> <password>
```

`ui-sweep.mjs` also fails a page whose content can't be scrolled to. Look at each screenshot with the Read tool before you call it done. Take the phone's straight after the tap, without scrolling: is the answer to that tap on the screen? (#928: a refusal showed below the fold.) For a step a sweep can't do (fill a form, press Book), use the built-in browser or Playwright inline in the shell, and screenshot the result.

## 4. Proof

- **Commands run:** each command and its result line.
- **Screenshots:** this session can't attach images to GitHub, so send them to Josh in the chat (SendUserFile) and write "phone and laptop, sent in chat" with the pages named.
- **Test plan on the production build:** when there is a plan, the sections you walked and the pass count.

**Last, before marking ready** (chores too), with everything pushed and the description written:

```bash
node scripts/ready.mjs <pull request number>
```

Its secret scan needs the whole history: `git fetch --unshallow origin develop` first in a shallow clone. A made-up key or token for the smoke test needs `betterleaks:allow` in a comment on its line, in the commit that adds it (#1097: found at the very end, it meant rewriting the branch).

It runs the whole unit suite and lint without the smoke test's settings, the type check as CI counts it, `db:generate` (expecting no schema changes), the docs guard on the description, and a trial merge with the base and every other open pull request. Paste its lines into Proof. A clash with another pull request doesn't fail it: say in both which merges first.

Stop the server when done, by its number: `kill "$(cat server.pid)"`. `pkill -f .output/server/index.mjs` also stops the shell it runs in, whose command line has those words (#1047).
