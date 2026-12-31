# Learnings: what tripped us and how we fixed it

Read this before changing auth, the database connection, deployment or payments, and look for the entries on your area in [`learnings/`](learnings/). Each entry gives the symptom you would see, the real cause, the fix, and how it is now caught. Decisions are in `decisions.md`; these are the history and the habits behind them.

- **Find one:** `node scripts/learnings.mjs` lists every entry, newest first; add words to keep those that have them all (`node scripts/learnings.mjs refund split`).
- **Add one** in the same pull request as any fix for a bug that cost more than an hour, or that unit tests did not catch: a new file `docs/learnings/<yyyy-mm-dd>-<short-title>.md`, its first line `## <yyyy-mm-dd> — <title> (#issue)`. Never add to this page or to another entry: two chats writing one file clash (D487; the docs guard fails a new section or table row in either). A fact in an old entry that is no longer true is put right where it is.

## Habits that would have saved most of the time

1. **Reproduce a production problem locally with the production build before changing anything.** On 28 Nov we spent most of a day fixing real but secondary bugs one Railway log at a time. Running `npm run build` and `node .output/server/index.mjs` against a local Postgres showed the actual error in minutes. How to do that is at the end of this file.
2. **Unit tests passing and the build passing prove little about the running server.** The smoke test (`.github/workflows/smoke.yml`, D21) runs the real server against a real database on a pull request labelled `smoke`, on releases and at night (D423). When a bug gets past it, add a check to the smoke test in the same pull request.
3. **Read the library's actual source when behaviour surprises you.** Better-Auth's options changed meaning between versions. `node_modules/better-auth/dist` showed the cause each time; guessing from the docs did not.
4. **Every pull request that adds a file in `supabase/migrations/` needs `npm run db:migrate` against Supabase before it is merged** (D18). Railway deploys on merge, and new code meeting the old schema fails at sign-in. Write migrations so the old code still works with the new schema (add columns, don't rename them), so applying them first is always safe.

5. **Test against a fresh database as well as an upgraded one.** A migration's backfill can make an upgraded database look right while new installs are wrong (D25: the bootstrap's 82Brands organisation joined as "host" on fresh databases only). The smoke test starts from an empty database; locally, create a second database and migrate it from zero.

## How to reproduce a production problem locally

1. Start a Postgres 17 (the sandbox uses `embedded-postgres`; locally, Docker `postgres:17` works). Create the roles the migrations expect: `anon`, `authenticated`, `service_role`.
2. Make a test env file with the same variable names as Railway but local values (never copy real secrets): `NUXT_DATABASE_URL`, `NUXT_BETTER_AUTH_SECRET`, `NUXT_APP_URL=http://localhost:3000`, `NUXT_SUPER_ADMIN_EMAILS`, `NUXT_SUPER_ADMIN_INITIAL_PASSWORD`, `NUXT_PAYSTACK_SECRET_KEY=sk_test_dummy`, `PORT=3000`.
3. `npm run db:migrate`, then `npm run build`, then `NODE_ENV=production node .output/server/index.mjs`.
4. Drive it with `curl`, keeping cookies (`-c`/`-b`): sign in at `/api/auth/sign-in/email` with an `origin` header, then request the pages. Watch the server output for `[unhandled]`.
5. If the build can't download fonts (no internet), temporarily disable the `@nuxt/fonts` providers in `nuxt.config.ts`, and **never commit that change**.
6. The smoke test in `.github/workflows/smoke.yml` is the same procedure as a script; copy from it.
