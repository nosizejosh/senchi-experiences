# 91 Scouts' pay

Decisions D503 and D504 (#1107). The files are `scoutPay*` in `layers/field/`; the table is `scout_pay_line` in `server/database/schema/field.ts`. For people: [91 Scouts' pay](../manual/91-scouts-pay.md). Test plan: Scouts D.

## A line for each thing that earned it

| `kind` | Earned by | One for each | `on_date` |
| --- | --- | --- | --- |
| `base`, `transport` | enough days in the field in a month that is over | scout and month | the month's last day |
| `partner` | `field_verify.fee_earned_at` ([78](78-verify-and-test.md)) | pack that passed its check | that day |
| `first_booking` | the partner's first completed booking | partner | its last day |
| `claw_back` | a sys-admin | fee | that day |

A line is never changed after it is made, but for the payout it joins. Unique indexes hold one of each, whatever runs twice. It copies what a statement says and keeps no name: `prospect_id` goes null when the business is cleared, and `payLineWords()` then says so. A line has no state of its own: `payout_id` says which payout, and that payout says whether it is paid.

Row-level security is on with no policy: only the server reads it.

## Working it out

`workOutScoutPay()` (`server/utils/scoutPay.ts`), under the payout list's lock, which its caller holds:

- the `field.scout-pay` job every night at 03:47 Accra time, before the 04:07 clear-out ([74](74-scouts.md)) and R22's measure at 06:37;
- each build of the payout list;
- a business cleared at its request, just before it goes;
- an account being deleted (`scoutPayBeforeRemoval()`), which waits when this month's base is earned already.

**Locks:** the payout list's first, then a business or a fee. `clear()` takes them in that order too.

Off means nothing new is earned, not that nothing is owed: it stops only when pay was never on (`scoutPayEver()`), and each line asks for its own moment.

**What was in force then** comes from the settings' history: `rulesEras()`, then `payOn(eras, when)`, which is null while pay was off. A fee goes by its moment, a day in the field by its day, a month by its last day. The eras are read before the transaction ([74](74-scouts.md)).

`field_verify.live_at` is the first time this saw the product on sale. It is written with plain SQL, so the business isn't counted as worked on ([D442](../decisions/D442-areas-are-data-and-one-business-is-one-prospect.md)).

A completed booking is an affiliate's: `REFUND_ON_ITS_WAY`, `REFUND_STILL_OWED` and `KEPT_NOTHING` are `referrals.ts`'s own.

## On the payout list

A scout is an `affiliate` row with `scout_id`, `active` false and the slug `s-<user id>`, so `payout.affiliate_id` pays them and [38](38-payouts.md) holds as it is written. `addScoutPay()` in `payoutList.ts` is the one place they join it. `joinPayout()` chooses the lines: all of them, or none of what was earned while more was taken back than that.

What tells a scout's payout from an affiliate's is a line of theirs, not `scout_id`: that goes null when the person is deleted. `listPayouts()`, `payoutItems()` and `affiliateStatement()` take `{ scouts }`, true only for a sys-admin. The affiliates' page and `saveAffiliate()` leave scouts out.

**Whose list:** the platform organisation's. `requirePayoutAccess()` (`layers/booking/server/utils/payoutAccess.ts`) opens it to a sys-admin; to anyone else it is still "not a host". The payout list, a payout, its lines, building, paying, checking and the statement use it; `account`, `recipients` and `shares`, which are a host's own settings, keep `requireHostAccess()`. A scout's payout's events are traced at `platform` level (`levelOf()`), so the platform organisation's own What happened leaves them out. System → Scouts' pay draws it with `<PayoutsBoard scouts>`.

## Routes (sys-admins)

| Route | What |
| --- | --- |
| `GET /api/admin/scout-pay` | each scout, what is owed, and their lines |
| `POST /api/admin/scout-pay/lines/:id/take-back` | `{ why, expectPesewas, note, confirm }`, two-step sign-in. The amount is only compared |
| `PUT /api/admin/scout-pay/people/:id` | `{ recipient }`: Paystack's code, two-step sign-in |
| `/api/host/82brands/payouts/…` | the list itself |

## R22

`triedAndSpent()` and `triedBehind()` (`server/utils/scoutPayMeasure.ts`) count for `costPerTestedExperience()` and for the control room's list, by the same rules (D504). It is worked out again each night, so a late day in the field puts a past month right. A claw-back counts in the month it is made. No number unless `payOnThroughout()` the month.

## To change something

- **An amount or a period:** `SCOUT_PAY_RULES` (`rules.scout-pay`).
- **Another thing that earns:** a `kind` in the table's checks, a unique index that holds it to one, a function in `scoutPay.ts`, and its words in `payLineWords()`.
- **What a day in the field is:** `fieldDays()`. Field check-ins (#1108) may be the better record.

## What happened

`scout_pay.worked_out` (how many lines, their sum), `.taken_back` (the line, why, the amount), `.account_set`. Platform only. A note goes beside its event; an account code is never in one.

## Checks

`tests/unit/field/scout-pay.test.ts`; `scripts/scout-pay-check.mjs` (smoke, payments group; `SHOTS=<folder>` keeps pictures), also with `NUXT_PAYOUTS_ENABLED=false`; `tests/unit/platform/one-way-doors.test.ts`; `scripts/rls-cross-tenant.mjs`.
