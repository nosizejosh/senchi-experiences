# 33 Test Lab: paid remote testers

Decision D64. Built in #279 (testers and plans) #280 (rounds, the report form, screenshots, the tester's pay), #281 (review and GitHub issues) and #282 (rounds, assignments, coverage, pay rates and the payout list). User guide: `manual/12-test-lab.md`.

## Where things are

| Part | File |
| --- | --- |
| Layer | `layers/testlab` (in `nuxt.config.ts` before `auth`) |
| Tables | `server/database/schema/testlab.ts`: `tester`, `test_plan`, `test_case` (migration 0021); `test_round`, `test_assignment`, `test_report`, `test_evidence` (0022) |
| Matrix and pay | `layers/testlab/shared/utils/labMatrix.ts` (the five cells, which tests each needs, whether a report fits); `labPay.ts` (rates, verified-minute cap, monthly pay); unit tests in `tests/unit/testlab/lab-rules.test.ts` |
| Guards | `requireLabAdmin()` (sys-admin), `requireTester()` (tester row; active and two-step sign-in unless told otherwise), `findTester()` |
| Plan CSV | `layers/testlab/shared/utils/testPlanCsv.ts`, used by the route and the page's preview; each plan's file in `docs/test-plans/` |
| Admin API | `GET/POST /api/admin/lab/testers`, `PATCH /api/admin/lab/testers/:id`, `GET/POST /api/admin/lab/plans`, `GET /api/admin/lab/plans/:id`; `GET /api/admin/lab/reports` (the queue, or `?report=`), `POST /api/admin/lab/reports/:id/review`; `GET/POST /api/admin/lab/rounds`, `GET/PATCH /api/admin/lab/rounds/:id` (detail with load and coverage), `POST /api/admin/lab/rounds/:id/assignments`, `DELETE /api/admin/lab/assignments/:id`; `GET/PUT /api/admin/lab/settings` (pay rates); `GET /api/admin/lab/pay?month=[&format=csv]` |
| GitHub | `layers/testlab/server/utils/github.ts` (REST, `NUXT_GITHUB_ISSUES_TOKEN`, `NUXT_GITHUB_REPO`); the issue's title and body in `shared/utils/labIssue.ts` (unit test `lab-issue.test.ts`) |
| Tester API | `GET /api/lab/me` (answers before two-step sign-in and when paused; MoMo details only with two-step sign-in), `PATCH /api/lab/me` (devices and MoMo; active and two-step sign-in); `GET /api/lab/rounds`, `POST /api/lab/reports`, `GET /api/lab/reports/:id`, `POST /api/lab/evidence`, `GET /api/lab/evidence/:id`, `GET /api/lab/pay?month=` |
| Pages | System → Test Lab (`/admin/<platform>/system/test-lab`); `/lab` (Rounds, My pay, My details) and `/lab/report/:assignment/:case` for testers |
| Checks | `scripts/test-lab-check.mjs` in the smoke test; `tests/unit/testlab/plan-csv.test.ts`; RLS in `tests/unit/schema/rls-coverage.test.ts` |

## Rules

- **Platform tables.** No `organization_id`; RLS on, no policy, revoked from `anon` and `authenticated`. Only server routes read them. `tester` is not in `ADMIN_READABLE_TABLES`.
- **Who gets in.** `/lab` is refused on the server (`server/middleware/2.lab-page.ts`): signed out → sign-in, not a tester → 404, check fails → 503. `/api/lab/*` answers 404 to non-testers, 403 when paused or without two-step sign-in. Admin routes are 401 signed out, 403 for everyone but sys-admins.
- **Adding a tester.** A new email gets an account with a random password and a verified address; the tester sets a password through "Forgot password", which proves the address. An existing account is linked. Sys-admins can't be testers (they review). A tester with no organisation lands on `/lab` from `/admin`.
- **Assignments and cells.** An assignment is one tester, one plan section and one cell of the matrix. Phone cells take the section's `guest` tests, the laptop cell its `backoffice` tests; `sysadmin` tests are never assigned. A report must be sent from a phone, browser and network that fit the cell (400 otherwise), so coverage means what it says.
- **Reports.** One per test per assignment. Pending or rejected reports can be changed and go back to review; accepted ones are locked. A failed or blocked test needs steps. Closed rounds take no reports.
- **Screenshots (D65).** Shrunk on the phone, at most 700 KB and 5 per report, 60 uploads an hour; JPEG, PNG or WebP. Stored in `test_evidence`, served to their tester and sys-admins only. Each upload deletes unattached ones older than 2 days and those of reports reviewed more than 60 days ago.
- **Review.** Only pending reports can be reviewed (409 otherwise). Reject needs a reason of 5 letters or more, which the tester sees; it earns nothing and the tester can send the report again. Accept sets verified minutes, never above `maxVerifiedMinutes()` (the minutes logged, at most 1.5 times the standard). An accepted fail or block can open a new issue (labels `bug`, `tester-report`; sets `new_issue`, which earns the bonus) or be linked to an open issue by number (a comment is added when GitHub is connected). Without the token a new issue answers 503 and nothing is saved. If GitHub refuses, nothing is saved either. Issues carry the test, build, device, network, town and steps, and link to the report; never the tester's name, contact or screenshots. Reviews are audited.
- **Rounds.** Open or closed; closed rounds take no reports or assignments. An assignment needs an active tester with a phone and browser listed for the cell (`canCover()`) and a section with tests for that cell; assigning the same section again is skipped. Assignments with reports can't be removed (409).
- **Coverage.** For each plan in a round, each section's cells: tests with an accepted report on that cell out of the tests the cell needs, whether anyone is assigned, or nothing for cells the section has no tests for. Load is each tester's minutes in the round against their monthly hours.
- **Payout list.** Accepted reports by review month, `monthPay()` per tester with MoMo details, a flag past a tester's hours and past the all-testers cap. The CSV (values starting `= + - @` are quoted against formula injection) is for paying by mobile money; each download is audited, with totals only.
- **Pay.** Counted from accepted reports by the month they were reviewed (`monthPay()`): verified minutes × the hourly rate, plus the bonus per new issue up to its cap. Rates are in `platform_setting` `testlab.pay`, defaults in `labPay.ts`.
- **Plans.** Tests are matched by number; a test dropped from a later load is retired, never deleted, so reports keep it. Any wrong line refuses the whole load.
- **Personal data.** MoMo numbers are stored as `0XXXXXXXXX`, shown to the tester and sys-admins only, never logged; audit entries name fields, never values or emails.
