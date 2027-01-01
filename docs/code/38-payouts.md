# 38 Payouts

Decision D124 (#46). What a host owes each partner, how it is paid, and the partner's monthly statement. The page is Back office → Payouts (`layers/booking/app/components/PayoutsBoard.vue`); the manual is `docs/manual/18-payouts.md`.

## Data

| Table / column | What |
| --- | --- |
| `booking_line.unit_net_pesewas` | What the partner is paid per unit, copied at submit (`planDay()` → `partnerSide()` → `partnerUnitPesewas()`): the product's net rate, or on commission the guest price less our commission. Null for the host's own products and for lines booked before #46. A move keeps it, except on a stay whose nights change kind (D364). |
| `booking_line.partner_terms` | What the partner keeps when a guest cancels, copied at submit: the product's `partner_cancellation`, else the partnership's `cancellation_scale` (D9). |
| `payout` | One per host, partner and bill: `code` `PO-<yyyymmdd of its Monday>-<nn>`, `status` owed, sending, awaiting_otp, paid or failed, `amount_pesewas` (the sum of its items), `method` manual or paystack, `reference`, `transfer_code`, `failure`, `sent_at` (when the last transfer was claimed; migration 0036). At most one `owed` per host and partner (partial unique index). RLS: the host's members read. |
| `payout.affiliate_id` | An affiliate's payout (#533, D228, migration 0062): set instead of `partner_organization_id` (now null for these; `payout_payee_check` wants exactly one). At most one `owed` per host and affiliate (`payout_affiliate_open_idx`). |
| `payout.affiliate_id`, for a scout | A scout is a payee as an affiliate is, on the platform organisation's own list; what is on it is `scout_pay_line` (#1107, D503, [91](91-scout-pay-and-signing.md)). |
| `affiliate_earning.payout_id` | The payout an earning is on; null until a build takes it, or for earnings marked paid by hand. |
| `tip_reward.payout_id` | A spotter's reward in cash (#1110, D508), on the platform organisation's own payout to an affiliate. `addTipRewards()` adds them in every build, before withholding; off with Rewards in cash ([92](92-spotter-tips.md)). |
| `payout_item` | One stop on a payout: `kind` delivered or late_cancel, copies of the booking code, label, day, units, unit rate and share kept, and the amount. Unique per booking line, so a stop is paid once. |

| `payout.split_pesewas` | What the partner already has from checkout for this payout (#67, D290, migration 0088): the sum of its `payout_credit` rows. Left to pay is amount − withheld − split − charge, everywhere. |
| `payment_split` | A partner's share of one guest payment, one row per payment and stop: `subaccount_ref`, `amount_pesewas` (after withholding), `status` pending, settled, unclear, not_made or returned. RLS: the host's members read. |
| `payout_credit` | How much of a settled share a payout counted. Worked out again on every build while the payout is owed. |
| `partner_profile.payout_subaccount_ref`, `payout_hint`, `payout_changed_at`, `payout_usable_from` | Paystack's subaccount, "MTN ••• 567", and when the account was set and can be paid. |

## Hosts' own stops (#730, D328)

What 82Brands pays a host for its own stays and experiences: a `payout` whose `partner_organization_id` is the host itself (`payeeKind: 'host'`).

| Table / column | What |
| --- | --- |
| `payout_item.gross_pesewas`, `taxes_pesewas` | Set only on a host's own stop: its price that counts, and the taxes in it, which 82Brands pays. `amount_pesewas` is what is left, less any commission (migrations 0107, 0110). |
| `host_payout_account` | Where the host is paid: Paystack's recipient code, "MTN ••• 567", when it changed and from when it can be paid. RLS on with no policy: the server's only. |

- **Sums:** `hostStops()` in `layers/booking/shared/utils/hostPay.ts`, pure. **Reading:** `ownStops()` in `layers/booking/server/utils/hostStops.ts` gives what is `owed` and what is `waiting`: `not_paid_up` (the guest hasn't paid it all), `refund_open` (a refund hasn't gone), `on_credit` (the company hasn't paid the cancellation charge) or `not_done` (ordered in the flat, not marked Done).
- **From when:** `paidHosts()` gives each host the day **Paying hosts** went on without a break, from the settings' history (`hostRulesOverTime()`, `rulesSince()`). A stop over before that day never joins, and cancelling its trip later doesn't change its day: it was paid by hand. A cancelled booking on credit that Finance settled by hand (`cancel_charge_pesewas` null) joins only with `charge_shares_at` set (#921, D394), cut to what is in.
- **Money back** after a paid trip cuts every stop in proportion to what is still held of the booking's total.
- **On a build,** `addHostStops()` locks the host's open payouts, then works out every stop on a host's payout that is owed or failed again. One owed a different amount, or nothing, comes off and joins as it now stands. An emptied payout is hidden and used again.
- **Before paying,** `lockToPay()` calls `hostBlockedOn()`, which runs `ownStops()` again and refuses on any difference.
- **Off** unless `NUXT_PAYOUTS_ENABLED` is true and **Paying hosts** (`rules.host-pay`, or `rules.host-pay@<host>`) is on; it is off by default, and `hostPayProblem()` refuses On (409) while payouts are off. The platform organisation is never paid.
- **Pages:** `<PayoutsBoard>` draws the list on a host's Payouts and, with `own`, in System → Hosts' payouts, where a sys-admin pays a host it is no member of (`GET /api/admin/host-payouts`).

### What 82Brands charges the host (#731, D329)

Nothing until a value is set (`HOST_CHARGE_RULES`, `rules.host-charge`).

- **Commission:** `ownStops()` reads the percent in force when each booking was made (`hostRulesOverTime()`, `commissionAt()`; none in a month that began on a subscription), and `hostStops()` takes it off the price before taxes. Kept on the item: `charge_percent`, `charge_pesewas`; `amount_pesewas` is what is left.
- **Subscription** (`layers/booking/server/utils/hostCharges.ts`): `chargeSubscriptions()` adds one `host_charge` for the month just over, at what was set as it began (`subscriptionFor()`), unique on host and month. `takeSubscription()` runs after withholding on every build and works out again what an owed payout takes (`host_charge_take`, `payout.charge_pesewas`), the oldest month first, never more than it has.
- A payout a subscription takes whole has nothing to send: it stays open, can't be marked paid, and the next stops join it.
- A failed payout keeps what it took when it was sent: taking more could leave it with nothing to send, and new stops never join it.
- **Written off** (#806, D371): `writeOffMonth()`, behind `POST /api/admin/host-payouts/:slug/write-off` (`requireMoneyAdmin()`), sets `host_charge.written_off_pesewas` to what no payout past `owed` or `failed` has taken, gives a failed one its take back, then runs `takeSubscription()` on the payout to pay. What is owed for a month is always `amount_pesewas − written_off_pesewas`: use that wherever months are summed.
- What is sent is always `amount − withheld − split − charge` (`leftToPay()`).

## Building the list

`buildPayouts()` (`layers/booking/server/utils/payoutList.ts`), one at a time under an advisory lock:

- the `payouts.build` job every Monday at 06:07 Africa/Accra (`layers/booking/server/plugins/payouts.ts`, `missed: 'once'`);
- `POST /api/host/:slug/payouts/build` (owners, admins, sys-admins).

It takes every partner line (supplier ≠ host) not on a payout yet that is owed (hosts' own: above):

- **delivered:** the booking is confirmed, balance_due, paid or completed, the line held, accepted or quoted, and its day is yesterday or before;
- **late cancellation:** the booking was cancelled with `cancel_reason = 'guest'` and had a successful payment, and the line was committed (not asked, or answered with no decline reason) and priced (an unpriced quote stop committed nothing, as D84). The share is `partnerKeeps(partner_terms, days from cancelled_at to the trip day)`; a share of 0 is never listed. On credit with the charge invoiced by the app it needs no payment (D287); settled by hand it needs `booking.charge_shares_at` and money in by bank (#921, D394). `takeSharesOff()` is the only thing that takes a partner's stop off a payout: those of such a charge, while it is owed or failed, under the list's lock (`lockList()`, before the booking's).

**Scouts** (`addScoutPay()`, #1107, D503): on the platform organisation's list, when it is on ([91](91-scout-pay-and-signing.md)).

**Affiliates** (`addAffiliateEarnings()`, D228): owed earnings not on a payout, on the host's bookings, with `on_date` before the first of this month (Accra), grouped by host and affiliate. They join the affiliate's open payout there, or a new one once what the affiliate is owed across hosts (these earnings and its open payouts) reaches `codes.affiliate.minPayoutPesewas`; less is counted as carried. The payout's amount is the sum of its earnings. Every build then works out withholding on every owed payout (`withholdOn()`: a partner, an affiliate that is a partner organisation as that organisation, a person at `individualsBp`; the year from `payeeYear()`), and `syncAffiliateEarnings()` brings any earning in line with its payout.

`owedFor()` in `layers/booking/shared/utils/payouts.ts` does the sums. A line with no copied rate uses today's product rate (`rate_from_today`); one with no rate at all is returned by `stopsWithoutRate()` and shown on the page.

## Shares paid at checkout (#67, D290)

Off unless payouts are on and System → Payments' `splitAtCheckout` is `on` (`rules.partner-payouts`). Sums: `layers/booking/shared/utils/splitCheckout.ts`; server: `layers/booking/server/utils/splitCheckout.ts`.

1. **Checkout.** `startCheckout()` calls `planShares()` inside the booking's lock, only for a charge of purpose `full` or `balance`. `splittable()` picks the stops (nothing on the booking still to be answered or priced, the partner keeps 100% from today, not already split or on a payout), `withholdingOn()` takes the tax off, `sharedAhead()` adds earlier shares to the year's threshold, `fitShares()` sends them in order until the payment less Paystack's fee runs out, the last in part. A stop with an unpaid earlier checkout is left out, since that link may still be paid. `keepShares()` writes the `pending` rows and `initializeCheckout()` sends `split: { type: 'flat', bearer_type: 'account', subaccounts }`. Reusing an open checkout reuses its shares. A 4xx from Paystack with shares is asked again without them (`dropShares()`), with a `split_refused` attention.
2. **Payment.** `settleCharge()` calls `settleShares()` with the shares on Paystack's own record (`verifyTransaction().splitShares`). An exact match is `settled`; anything else is `unclear`, with a `payout_problem` attention. It never guesses. It locks the stops' payouts first; a share that lands on one already sent or paid, or on a stop another payment had already sent, raises `split_twice`.
3. **The list.** After withholding, `creditPayout()` counts settled shares against each partner payout that is owed or failed: its own stops' first, then shares for nothing in the end (the stop or booking ended with nothing owed, or was paid for twice). A share for a trip still to come is never taken off another trip's payout. A payout covered whole becomes `paid` with `method` null, reference `At checkout` and `paid_at` the day the last share settled, so it is taxed in the right month.
4. **Paying the rest.** Mark paid and Pay now lock the payout, then `blockedOn()` refuses (409) while a share on one of its stops is unclear, still being settled, or was settled after the list was built.
5. **A person's word.** `POST /api/host/:slug/payouts/shares/:id` (`decideShare()`, sys-admin, two-step sign-in, a note and `confirm`): `made` (with the amount that reached the partner) or `not_made` for an unclear share, `returned` for a settled one. What a sent or paid payout has counted stands; only the rest can come back. The list is built again.

`moveBooking()` refuses a booking with any share pending, settled or unclear. `openShares()` lists shares for the host's Payouts and the partner's Your money.

`sweepUnearnedShares()` (the five-minute payments sweep) raises one attention per share whose booking ended. A guest's own cancellation or a swapped stop waits 8 days first, because the Monday list usually owes the partner for it.

## The payout account (#67, D290)

`savePayoutAccount()` (`layers/booking/server/utils/payoutDetails.ts`) is the only writer: the partner's own route (`PUT /api/partner/:slug/payout-details`: owners and admins, two-step sign-in, 5 an hour) and the sys-admin's (`POST …/payouts/recipients`). It makes a transfer recipient and a new subaccount at Paystack, then swaps both in under a lock. If Paystack refuses the subaccount, the old one is cleared and the partner is paid from the list. A partner's own change of an account sets `payout_usable_from` by `changeHoldHours`; until then Pay now is 409 and `planShares()` leaves the partner out. Owners and admins are emailed through the outbox.

## Paying

The list's routes ask `requirePayoutAccess()` (a host's own payout account, recipients and shares keep `requireHostAccess()`): a host's list as before, or the platform organisation's own, where scouts are paid, for sys-admins alone (#1107).

| Route | Who | What |
| --- | --- | --- |
| `GET /api/host/:slug/payouts` | members | the list, stops with no rate, partners, `transfersOn`, `canMarkPaid`, `canTransfer` |
| `GET /api/host/:slug/payouts/:id` | members | a payout's items |
| `GET`, `PUT …/payouts/account` | members read; the host's own owners and admins set it, two-step sign-in, payouts on | where the host is paid for its own stops (#730) |
| `POST …/payouts/:id/paid` | owners, admins, sys-admins, two-step sign-in; a host's own, an affiliate's or a scout's only a sys-admin | `{ reference, expectPesewas }`: owed or failed → paid, `method` manual |
| `POST …/payouts/recipients` | sys-admin, two-step sign-in, payouts on | registers mobile money with Paystack; stores only its codes and the last three digits on `partner_profile` |
| `POST …/payouts/shares/:id` | sys-admin, two-step sign-in | what happened to a share paid at checkout (#67) |
| `POST …/payouts/:id/send` | sys-admin, two-step sign-in, payouts on | `{ expectPesewas }`: claims owed or failed → sending, then `disburse()` |
| `POST …/payouts/:id/otp` | sys-admin, two-step sign-in | `{ otp }` or `{ resend: true }` (D25); the code is never logged |
| `POST …/payouts/:id/check` | owners, admins, sys-admins | asks Paystack (`verify()`), records the result |
| `GET …/payouts/statement?partner=\|affiliate=&month=&format=` | members | CSV or PDF; one of partner or affiliate |

After a transfer, `checkPayout()` asks Paystack (`GET /transfer/verify/:reference`). If success matches the amount, the payout is paid. If the transfer failed, was reversed, abandoned or rejected, it is failed and owed again. Paystack holding the transfer for the code gives `awaiting_otp`. A transfer with no clear answer (no reply in 30 seconds or a 5xx; `DisburseResult.unclear`) stays `sending` with a note, and a second send is refused (409) until a check settles it. `not_found` counts as nothing sent only 10 minutes after `sent_at`. The write after `disburse()` is guarded (`status = 'sending'` and the same reference), so a notice that settled it first wins. Pay now refuses above System → Payments' `transferCapPesewas` (GH₵20,000 by default, D12, #659; `rules.paystack`). `sweepStuckPayouts()` (called by the payments sweep) raises a `payout_problem` attention for a transfer sending over 30 minutes; checks raise one for a failure or reversal, and `settleTransfer()` for a notice about an earlier attempt or a hand-paid payout. The `transfer.success`, `transfer.failed` and `transfer.reversed` notices go through the `payments.event` job to `settleTransfer()`, which runs the same check.

An affiliate's payout is sent to `affiliate.payout_recipient_ref`, and only a sys-admin may mark one paid (`paid.post.ts`; owners and admins get 403). Withholding for a person is stored as `wht_kind = 'individual'`. `markPaid()` (in the same transaction) and `checkPayout()` (after a status change, and on every check) call `syncAffiliateEarnings()`: its earnings become paid with the payout's `paid_at`, `paid_by` and `reference`, or owed again after a reversal; they carry no withholding (it stays on the payout), so `payeeYear()` and `withheldMonthly()` leave out earnings that are on a payout. A tour organiser is paid through an affiliate row of theirs (D429, [70](70-organisers.md)), so all of this is theirs too; a paused one is paid below the smallest payout.

The payout adapter reaches Paystack through `paystackBase()`, like collections: the stand-in at `NUXT_PAYSTACK_API_BASE` only with a test key on localhost. That is why CI runs with `NUXT_PAYOUTS_ENABLED=true`.

## Statements

`affiliateStatement()` (D228) lists an affiliate's earnings on the host's bookings with `on_date` in the month, each as one `affiliate` row, with its payout (or none yet) and how it was paid (a pre-#533 hand-marked earning as `manual`); 404 for an affiliate with neither at the host. With no host it covers every host, for a tour organiser's own statement (#992, D429; `payee = 'organiser'`). What this organisation's payouts paid them for spotters' tips is there too, one `tip` row a reward by the day it was given (#1374, [92](92-spotter-tips.md)). `Statement.payee = 'affiliate'` changes the PDF's heading and notes. `partnerStatement()` lists the items of the host's payouts to that partner whose day falls in the month (404 for a partner the host has no partnership with). `statementCsv()` gives one row per stop in cedis, a formula-looking cell made inert, then totals. `statementLines()` and `textPdf()` (`server/utils/simplePdf.ts`) give an A4 PDF in Courier, written by hand with no library; text is kept to the standard fonts' characters (`pdfText()`).

## Checks

Hosts' own stops: `tests/unit/booking/host-pay.test.ts`, `host-stops-off.test.ts` (payouts off) and `scripts/host-payout-check.mjs` (smoke step "Paying hosts for their own stays and experiences, and what they are charged"). Run the script with payouts on and with `NUXT_PAYOUTS_ENABLED=false` on the server and the script: CI has only the first.

`tests/unit/booking/split-checkout.test.ts` and `scripts/split-payout-check.mjs` (smoke step "partners paid at checkout") cover shares and payout accounts (#67). `tests/unit/booking/payouts.test.ts` (sums, list week, CSV, PDF structure); `scripts/payout-check.mjs` (smoke step "The payout list, paying partners and their statements", affiliates included); `scripts/tax-check.mjs` (a person's withholding on its payout, counted once); `scripts/api-cross-tenant.mjs` (another host's payouts are 404 or refused); `scripts/rls-cross-tenant.mjs` (`payout`, `payout_item`).
