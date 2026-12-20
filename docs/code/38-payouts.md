# 38 Payouts

Decision D124 (#46). What a host owes each partner, how it is paid, and the partner's monthly statement. The page is Back office → Payouts (`layers/booking/app/pages/admin/[tenant_slug]/payouts.vue`); the manual is `docs/manual/18-payouts.md`.

## Data

| Table / column | What |
| --- | --- |
| `booking_line.unit_net_pesewas` | What the partner is paid per unit, copied at submit (`planDay()` → `partnerSide()` → `partnerUnitPesewas()`): the product's net rate, or on commission the guest price less our commission. Null for the host's own products and for lines booked before #46. |
| `booking_line.partner_terms` | What the partner keeps when a guest cancels, copied at submit: the product's `partner_cancellation`, else the partnership's `cancellation_scale` (D9). |
| `payout` | One per host, partner and bill: `code` `PO-<yyyymmdd of its Monday>-<nn>`, `status` owed, sending, awaiting_otp, paid or failed, `amount_pesewas` (the sum of its items), `method` manual or paystack, `reference`, `transfer_code`, `failure`, `sent_at` (when the last transfer was claimed; migration 0036). At most one `owed` per host and partner (partial unique index). RLS: the host's members read. |
| `payout.affiliate_id` | An affiliate's payout (#533, D228, migration 0062): set instead of `partner_organization_id` (now null for these; `payout_payee_check` wants exactly one). At most one `owed` per host and affiliate (`payout_affiliate_open_idx`). |
| `affiliate_earning.payout_id` | The payout an earning is on; null until a build takes it, or for earnings marked paid by hand. |
| `payout_item` | One stop on a payout: `kind` delivered or late_cancel, copies of the booking code, label, day, units, unit rate and share kept, and the amount. Unique per booking line, so a stop is paid once. |

## Building the list

`buildPayouts()` (`layers/booking/server/utils/payoutList.ts`), one at a time under an advisory lock:

- the `payouts.build` job every Monday at 06:07 Africa/Accra (`layers/booking/server/plugins/payouts.ts`, `missed: 'once'`);
- `POST /api/host/:slug/payouts/build` (owners, admins, sys-admins).

It takes every partner line (supplier ≠ host) not on a payout yet that is owed:

- **delivered:** the booking is confirmed, balance_due, paid or completed, the line held, accepted or quoted, and its day is yesterday or before;
- **late cancellation:** the booking was cancelled with `cancel_reason = 'guest'` and had a successful payment, and the line was committed (not asked, or answered with no decline reason) and priced (an unpriced quote stop committed nothing, as D84). The share is `partnerKeeps(partner_terms, days from cancelled_at to the trip day)`; a share of 0 is never listed.

**Affiliates** (`addAffiliateEarnings()`, D228): owed earnings not on a payout, on the host's bookings, with `on_date` before the first of this month (Accra), grouped by host and affiliate. They join the affiliate's open payout there, or a new one once what the affiliate is owed across hosts (these earnings and its open payouts) reaches `codes.affiliate.minPayoutPesewas`; less is counted as carried. The payout's amount is the sum of its earnings. Every build then works out withholding on every owed payout (`withholdOn()`: a partner, an affiliate that is a partner organisation as that organisation, a person at `individualsBp`; the year from `payeeYear()`), and `syncAffiliateEarnings()` brings any earning in line with its payout.

`owedFor()` in `layers/booking/shared/utils/payouts.ts` does the sums. A line with no copied rate uses today's product rate (`rate_from_today`); one with no rate at all is returned by `stopsWithoutRate()` and shown on the page.

## Paying

| Route | Who | What |
| --- | --- | --- |
| `GET /api/host/:slug/payouts` | members | the list, stops with no rate, partners, `transfersOn`, `canMarkPaid`, `canTransfer` |
| `GET /api/host/:slug/payouts/:id` | members | a payout's items |
| `POST …/payouts/:id/paid` | owners, admins, sys-admins, two-step sign-in | `{ reference, expectPesewas }`: owed or failed → paid, `method` manual |
| `POST …/payouts/recipients` | sys-admin, two-step sign-in, payouts on | registers mobile money with Paystack; stores only the recipient code on `partner_profile` |
| `POST …/payouts/:id/send` | sys-admin, two-step sign-in, payouts on | `{ expectPesewas }`: claims owed or failed → sending, then `disburse()` |
| `POST …/payouts/:id/otp` | sys-admin, two-step sign-in | `{ otp }` or `{ resend: true }` (D25); the code is never logged |
| `POST …/payouts/:id/check` | owners, admins, sys-admins | asks Paystack (`verify()`), records the result |
| `GET …/payouts/statement?partner=\|affiliate=&month=&format=` | members | CSV or PDF; one of partner or affiliate |

After a transfer, `checkPayout()` asks Paystack (`GET /transfer/verify/:reference`). If success matches the amount, the payout is paid. If the transfer failed, was reversed, abandoned or rejected, it is failed and owed again. Paystack holding the transfer for the code gives `awaiting_otp`. A transfer with no clear answer (no reply in 30 seconds or a 5xx; `DisburseResult.unclear`) stays `sending` with a note, and a second send is refused (409) until a check settles it. `not_found` counts as nothing sent only 10 minutes after `sent_at`. The write after `disburse()` is guarded (`status = 'sending'` and the same reference), so a notice that settled it first wins. Pay now refuses above System → Payments' `transferCapPesewas` (GH₵20,000 by default, D12, #659; `rules.paystack`). `sweepStuckPayouts()` (called by the payments sweep) raises a `payout_problem` attention for a transfer sending over 30 minutes; checks raise one for a failure or reversal, and `settleTransfer()` for a notice about an earlier attempt or a hand-paid payout. The `transfer.success`, `transfer.failed` and `transfer.reversed` notices go through the `payments.event` job to `settleTransfer()`, which runs the same check.

An affiliate's payout is sent to `affiliate.payout_recipient_ref`, and only a sys-admin may mark one paid (`paid.post.ts`; owners and admins get 403). Withholding for a person is stored as `wht_kind = 'individual'`. `markPaid()` (in the same transaction) and `checkPayout()` (after a status change, and on every check) call `syncAffiliateEarnings()`: its earnings become paid with the payout's `paid_at`, `paid_by` and `reference`, or owed again after a reversal; they carry no withholding (it stays on the payout), so `payeeYear()` and `withheldMonthly()` leave out earnings that are on a payout.

The payout adapter reaches Paystack through `paystackBase()`, like collections: the stand-in at `NUXT_PAYSTACK_API_BASE` only with a test key on localhost. That is why CI runs with `NUXT_PAYOUTS_ENABLED=true`.

## Statements

`affiliateStatement()` (D228) lists an affiliate's earnings on the host's bookings with `on_date` in the month, each as one `affiliate` row, with its payout (or none yet) and how it was paid (a pre-#533 hand-marked earning as `manual`); 404 for an affiliate with no earnings at the host. `Statement.payee = 'affiliate'` changes the PDF's heading and notes. `partnerStatement()` lists the items of the host's payouts to that partner whose day falls in the month (404 for a partner the host has no partnership with). `statementCsv()` gives one row per stop in cedis, a formula-looking cell made inert, then totals. `statementLines()` and `textPdf()` (`server/utils/simplePdf.ts`) give an A4 PDF in Courier, written by hand with no library; text is kept to the standard fonts' characters (`pdfText()`).

## Checks

`tests/unit/booking/payouts.test.ts` (sums, list week, CSV, PDF structure); `scripts/payout-check.mjs` (smoke step "The payout list, paying partners and their statements", affiliates included); `scripts/tax-check.mjs` (a person's withholding on its payout, counted once); `scripts/api-cross-tenant.mjs` (another host's payouts are 404 or refused); `scripts/rls-cross-tenant.mjs` (`payout`, `payout_item`).
