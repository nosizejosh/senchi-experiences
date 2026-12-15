# 35 One-way doors

Decision D88 (#329). Most changes are two-way doors: a bad layout or a wrong word can be fixed tomorrow. A few can't be undone once they've happened. Those get a hard block in code, a check that proves the block, and Josh's review. Everything else (copy, layout, docs, back-office UI) needs only green CI and the Test Lab.

## The doors

| Door | Hard block in code | Check that covers it | Josh reviews |
| --- | --- | --- | --- |
| **Money moving**: charges, refunds, payouts, transfers | Amounts only from the server (D35); refunds and payouts admin-only with two-step sign-in (D23, D61); a guest cancellation's refund by the host's owners and admins too, each with two-step sign-in, its refunds reserved in the same transaction as the cancellation (D84); payouts off unless `NUXT_PAYOUTS_ENABLED=true` (D12); pay now only by a sys-admin with two-step sign-in, claimed before the transfer so it sends once, never sent again after no clear answer, paid only on Paystack's own record (D124); a stand-in Paystack in tests, test keys only | Smoke: payment endpoints 401 signed out; `two-factor-check.mjs` (money routes need two-step sign-in); `payment-check.mjs`, `booking-check.mjs`; `tests/unit/payments/payouts.test.ts` (master switch); `payout-check.mjs` (pay now, the code, refusals, no answer, reversals); `browser-never-paid.test.ts` | Yes |
| **Messages to real people**: email, WhatsApp, SMS | Every email goes through `resendInstance` (`server/utils/drivers.ts`), which asks the outbox first (`server/utils/outbox.ts`). Unless `NUXT_MESSAGES_LIVE=true`, only the super-admins and `NUXT_MESSAGES_ALLOWLIST` get mail; the rest is held as a log line with a keyed tag, never the address. Guests' receipts (D101) go the same way, once per payment or refund (`receipt` table), from settings only. Every SMS goes through `sendSms()` (`server/utils/sms.ts`, D102), which asks the outbox the same way. No WhatsApp is sent yet: a new sender must call `heldRecipients()` the same way | `tests/unit/platform/one-way-doors.test.ts` (only `drivers.ts` and `sms.ts` talk to a provider; a held email never reaches Resend); `sms.test.ts` (a held SMS never reaches Arkesel, no number in the log); `no-sender-in-code.test.ts` (no address or own domain in server code); `receipt-check.mjs` (a guest's receipt held, an allowlisted one not); smoke: a password reset to a user not on the list is held and the log has no address | Yes |
| **Destructive database changes** | Migrations only add (D29) | Migration guard fails drops, renames, retypes and truncates unless Josh adds `destructive-migration-approved` | Yes |
| **Deleting guest or tenant data** | Guest data (bookings, lines, payers, payments, refunds, interest sign-ups) is never hard-deleted: no route deletes it. Bookings and payments are also refused by the database (`on delete restrict` to the organisation); interest sign-ups go with their theme (`on delete cascade`, #347), so themes are never deleted either. The rule for a request to be forgotten: anonymise or mark the record, never remove it (no such feature yet, #348). Organisations: Better-Auth's delete is off (`disableOrganizationDeletion`); `DELETE /api/org/delete` refuses 82Brands, hosts and partners (409, #346) | `one-way-doors.test.ts` (no `.delete()` or `DELETE FROM` on guest tables or themes; the switch stays off); smoke: both deletes refused, organisations still there | Yes |
| **Publishing**: releases, the `/api/v1` contract, indexed pages | Releases only through `release/*` → `master` and `release.yml` (D29); `/api/v1` additive only (D55); sitemap and `llms.txt` from published records only | Docs guard (base branch, D87); smoke: OpenAPI paths and fields, drafts never listed | Yes |
| **Auth, permissions and RLS** | Server-side checks on every route (D27); RLS on every tenant table (D24) | `rls-coverage.test.ts`, `rls-cross-tenant.mjs`, `api-cross-tenant.mjs`; smoke security checks (signed out, wrong role, secrets never readable) | Yes |
| **Secrets and env** | Never committed or printed; `.env.example` lists names only | Smoke: secrets never readable through the admin API | Yes |

## How a pull request is labelled

The docs guard (`scripts/pr-guard.mjs`, `DOORS`) labels a pull request **`one-way-door`** when it changes a door's files or adds a line that opens one:

- Money: `layers/payments/`, and the booking layer's checkout, settling, payment jobs, refunds and payouts.
- Messages: `server/utils/drivers.ts`, `server/utils/sms.ts`, `server/utils/outbox.ts`, or an added line in server code that sends (`resendInstance`, `emails.send(`, a WhatsApp or SMS API).
- Destructive database changes: an added `DROP`, `TRUNCATE`, `DELETE FROM`, `UPDATE … SET`, or column drop, rename or retype in a migration.
- Deleting data: `server/api/org/delete*`, or an added `.delete(<guest or tenant table, or theme>)` in server code.
- Publishing: `release.yml`, `docs/releases.md`, `/api/v1` and its contract (`layers/catalogue/shared/utils/apiV1.ts`), the sitemap, `robots.txt` and `llms.txt`.
- Auth: `server/utils/auth.ts` and the permission helpers, middleware, `layers/auth/server/`, or an added policy, `ROW LEVEL SECURITY`, `GRANT` or `REVOKE` in a migration.
- Secrets: `.env.example`, `runtimeConfig.ts`, `migrate.yml` and `branch-cleanup.yml`, or an added `secrets.`, `permissions:` or secret-named variable in a workflow or `nuxt.config.ts`.

When the pull request is ready, its **One-way door** section must name the door and where the proof is (not "none"), or the docs guard fails. Josh reviews `one-way-door` pull requests before merging; the label stays once added. Change the list here and in `DOORS` together.

## Staging and the outbox

Staging (Railway, following `develop`) runs without `NUXT_MESSAGES_LIVE`, so it emails only the super-admins and the addresses in `NUXT_MESSAGES_ALLOWLIST`. Add a tester's email there before inviting them. Set `NUXT_MESSAGES_LIVE=true` only on the environment that serves real guests (the production environment at go-live, D28). SMS (`server/utils/sms.ts`, D102) follows the same rules: allowlist numbers in +233… form. Held messages show in the Railway log as `[outbox] email held, not sent` (or `[outbox] sms held, not sent` … to=<tag> subject="…"` (the subject with addresses and numbers taken out), and in the audit log with status `held`. A production server with a Resend key but sending not live warns once at start of sending.

**At go-live** (a release checklist item): set `NUXT_MESSAGES_LIVE=true` on the production environment, then reset your own password there from an address not on the allowlist and check it arrives. For SMS (D102), before then: buy an Arkesel bundle, get the sender ID approved (it takes days), set the three `NUXT_SMS_` variables in production, and after going live book with only a phone that isn't on the allowlist and check its receipt arrives. Forgetting it means guests get no reset, verification or invitation emails.
