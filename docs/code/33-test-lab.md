# 33 Test Lab: paid remote testers

Decision D64. Built in #279 (testers and plans); rounds and the report form (#280), review and GitHub issues (#281), coverage and pay (#282) follow. User guide: `manual/12-test-lab.md`.

## Where things are

| Part | File |
| --- | --- |
| Layer | `layers/testlab` (in `nuxt.config.ts` before `auth`) |
| Tables | `server/database/schema/testlab.ts`: `tester`, `test_plan`, `test_case` (migration 0021) |
| Guards | `requireLabAdmin()` (sys-admin), `requireTester()` (tester row; active and two-step sign-in unless told otherwise), `findTester()` |
| Plan CSV | `layers/testlab/shared/utils/testPlanCsv.ts`, used by the route and the page's preview; each plan's file in `docs/test-plans/` |
| Admin API | `GET/POST /api/admin/lab/testers`, `PATCH /api/admin/lab/testers/:id`, `GET/POST /api/admin/lab/plans`, `GET /api/admin/lab/plans/:id` |
| Tester API | `GET /api/lab/me` (answers before two-step sign-in and when paused; MoMo details only with two-step sign-in), `PATCH /api/lab/me` (devices and MoMo; active and two-step sign-in) |
| Pages | System → Test Lab (`/admin/<platform>/system/test-lab`); `/lab` for testers |
| Checks | `scripts/test-lab-check.mjs` in the smoke test; `tests/unit/testlab/plan-csv.test.ts`; RLS in `tests/unit/schema/rls-coverage.test.ts` |

## Rules

- **Platform tables.** No `organization_id`; RLS on, no policy, revoked from `anon` and `authenticated`. Only server routes read them. `tester` is not in `ADMIN_READABLE_TABLES`.
- **Who gets in.** `/lab` is refused on the server (`server/middleware/2.lab-page.ts`): signed out → sign-in, not a tester → 404, check fails → 503. `/api/lab/*` answers 404 to non-testers, 403 when paused or without two-step sign-in. Admin routes are 401 signed out, 403 for everyone but sys-admins.
- **Adding a tester.** A new email gets an account with a random password and a verified address; the tester sets a password through "Forgot password", which proves the address. An existing account is linked. Sys-admins can't be testers (they review). A tester with no organisation lands on `/lab` from `/admin`.
- **Plans.** Tests are matched by number; a test dropped from a later load is retired, never deleted, so reports keep it. Any wrong line refuses the whole load.
- **Personal data.** MoMo numbers are stored as `0XXXXXXXXX`, shown to the tester and sys-admins only, never logged; audit entries name fields, never values or emails.
