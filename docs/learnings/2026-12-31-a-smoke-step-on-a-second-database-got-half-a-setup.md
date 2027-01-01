## 2026-12-31 — A smoke step on a second database got half a setup (#1278)

| What happened | Why | Now |
|---|---|---|
| `activity-check` failed on a second local database with nothing wrong (#1096) | `smoke-step.mjs` moved the app with `NUXT_DATABASE_URL`, but forty lines of the workflow named `senchi` for psql, so "The admin owns Senchi Retreat" wrote its row in the other one | The job sets `PG*` once and no step names the database; `smoke-step.mjs` sets them from the address. `smoke-step.test.ts` fails a step that names it |
