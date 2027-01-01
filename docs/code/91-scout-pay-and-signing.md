# 91 Scouts' pay, and signing on a phone

Two things in `layers/field/`: what a scout earns (#1107), and the agreement their partner signs (#1105, [below](#signing-the-agreement-on-a-phone)).

Decisions D503 and D504 (#1107). The files are `scoutPay*` in `layers/field/`; the table is `scout_pay_line` in `server/database/schema/field.ts`. For people: [91 Scouts' pay](../manual/91-scouts-pay.md). Test plan: Scouts D.

## A line for each thing that earned it

| `kind` | Earned by | One for each | `on_date` |
| --- | --- | --- | --- |
| `base`, `transport` | enough days in the field in a month that is over | scout and month | the month's last day |
| `partner` | `field_verify.fee_earned_at` ([78](78-verify-and-test.md)) | pack that passed its check | that day |
| `first_booking` | the partner's first completed booking | partner | its last day |
| `claw_back` | a sys-admin | fee | that day |

A line is never changed after it is made, but for the payout it joins. One that took a fee back goes when it is undone ([D537](../decisions/D537-a-fee-taken-back-by-mistake-is-undone.md)). Unique indexes hold one of each, whatever runs twice. It copies what a statement says and keeps no name: `prospect_id` goes null when the business is cleared, and `payLineWords()` then says so. A line has no state of its own: `payout_id` says which payout, and that payout says whether it is paid.

Row-level security is on with no policy: only the server reads it.

## Working it out

`workOutScoutPay()` (`server/utils/scoutPay.ts`), under the payout list's lock, which its caller holds:

- the `field.scout-pay` job every night at 03:47 Accra time, before the 04:07 clear-out ([74](74-scouts.md)) and R22's measure at 06:37;
- each build of the payout list;
- a business cleared at its request, just before it goes;
- an account being deleted (`scoutPayBeforeRemoval()`), which waits when this month's base is earned already.

**Locks:** the payout list's first, then a business or a fee. `clear()` takes them in that order too. `lockFees()` is the last: `earnFee()` and `undoTakeBack()` take it, so two fees for one business never both stand.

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
| `POST /api/admin/scout-pay/lines/:id/undo` | `{ reason, confirm }`, two-step sign-in, by the id of the line that took the fee. 409 once its payout is being sent or paid, or when `whyNotStand()` says no: another fee stands for the business, or it was cleared. The page asks it too, and offers no Undo then |
| `PUT /api/admin/scout-pay/people/:id` | `{ recipient }`: Paystack's code, two-step sign-in |
| `/api/host/82brands/payouts/…` | the list itself |

## R22

`triedAndSpent()` and `triedBehind()` (`server/utils/scoutPayMeasure.ts`) count for `costPerTestedExperience()` and for the control room's list, by the same rules (D504). It is worked out again each night, so a late day in the field puts a past month right. A claw-back counts in the month it is made. No number unless `payOnThroughout()` the month.

## To change something

- **An amount or a period:** `SCOUT_PAY_RULES` (`rules.scout-pay`). `partnerPesewas` is also what a partner whose tip brings another earns ([92](92-spotter-tips.md)).
- **Another thing that earns:** a `kind` in the table's checks, a unique index that holds it to one, a function in `scoutPay.ts`, and its words in `payLineWords()`.
- **What a day in the field is:** `fieldDays()`. Field check-ins (#1108) may be the better record.

## What happened

`scout_pay.worked_out` (how many lines, their sum), `.taken_back` (the line, why, the amount), `.take_back_undone` (the same, for the fee that stands again), `.account_set`. Platform only. A note goes beside its event; an account code is never in one.

## Checks

`tests/unit/field/scout-pay.test.ts`; `scripts/scout-pay-check.mjs` (smoke, payments group; `SHOTS=<folder>` keeps pictures), also with `NUXT_PAYOUTS_ENABLED=false`; `tests/unit/platform/one-way-doors.test.ts`; `scripts/rls-cross-tenant.mjs`.

# Signing the agreement on a phone

Decisions D505 and D506 (#1105). The files are `agreement*` in `layers/field/`; the tables are `partner_agreement` and `scout_phone` in `server/database/schema/field.ts`. For people: [43 Scouts](../manual/43-scouts.md#the-agreement). Test plan: Scouts E.

## Where an agreement stands

`open` (a link to sign) → `signed` (by the partner) → `countersigned` (by us). Or `void`, with why: `replaced` by a new link, `changed` since, ended by the `office`, `cleared`. One `open` or `signed` for a business at a time (`partner_agreement_live_idx`).

| File | What |
| --- | --- |
| `shared/utils/agreementText.ts` | the words, by version, with whether they are a draft and what they say in numbers (`termsApart()`). The page a partner reads never loads it. Never edit one: add the next, and its fingerprint to `agreement.test.ts` |
| `shared/utils/agreement.ts` | pure: the schedule from the pack, the body, what the fingerprint is of, the name, the PDF's lines |
| `server/utils/agreement.ts` | the switch, links, whose numbers are ours, `changedSince()`, `packMoved()` |
| `server/utils/agreementMake.ts` | the scout's: what is in the way, a new link |
| `server/utils/agreementSign.ts` | the partner's: the page, the code, the signature |
| `server/utils/agreementOffice.ts` | ours: the list, countersigning, the PDF, copies, scouts' numbers |
| `server/utils/agreementGate.ts` | `agreementBlocks()`: why a product can't go on sale |

## What holds it

- **Nothing to steal in the table:** a link is the row's id and an HMAC (`agreementToken()`), one kind to sign with and one that opens the copy. A code is kept only as an HMAC tied to its agreement.
- **Counted in the database,** each in one statement: a code before it is sent, a try before it is compared. Requests at once can't pass a limit.
- **`changedSince()`** is asked before a code goes, before they sign and before we do. It compares the pack's schedule now with the one in the row.
- **`partner_agreement_fixed`**, a trigger: the words, the schedule, who we were, the name of the business, the number and the fingerprint never change; only an open one is signed, only a signed one countersigned; a signature never changes; one both signed never changes and is never deleted; an ended one stays as it ended. A business or a scout may go null when it is deleted, never become another. Emptying the whole table by hand isn't refused: that takes the database owner, and a trigger for it needs Josh's label on the migration guard.
- **Locks:** the business (`field_prospect`) first, then its agreement: `makeAgreement()`, `countersign()` and `clear()` alike. So a pack being saved is waited for, and seen.
- **Our call's number** is kept on `field_verify.called_phone`; `countersign()` asks for one that passed on the agreement's number.
- **A scout's numbers** are all kept (`scout_phone`, one `current`), and each is refused. Forgetting them is only for somebody who isn't a scout any more.
- **Its links are keys:** masked in the access log (`server/middleware/0.common.ts`), left out of the guest worker's kept pages (`pwa-options.ts`) and sent `no-store` (`/sign/**` in `nuxt.config.ts`).
- **Whose phone:** `signed_on` is `scout` when somebody of ours was signed in on it, or the scout's page opened it. Otherwise it says only that it came by the link.
- **The nightly clear-out** counts an agreement as something done with a business (`prospectLast`).
- **RLS** is on for both tables with no policy.
- **After signing** the link says only that it was signed.

## Going on sale

`products/[id].patch.ts` is the one place that puts a product on sale, and it asks `agreementBlocks()` when a product goes on. The product's page and the list ask it too, for what isn't on sale. A product from a pack (`field_verify.product_id`) goes by its business's newest agreement that hasn't ended, whatever the switch says: open or signed blocks it, and so does one both signed when the pack says something else now (`packMoved()`). Any other product of a partner needs, while signing is on, the paper one (`partnership.signed_on`, with `agreement_file_id` where a copy is needed). Countersigning writes neither of those.

**What the product pays (#1381, [D538](../decisions/D538-a-paper-agreements-day-and-a-signed-price.md)):** `rateNotSigned()` (pure) holds its net, weekend and peak rates, and what they are per, to the schedule's `rate-` lines, in the schedule's own words. `agreementBlocks()` asks it as a product goes on sale. `newRateBlocks()` asks it when a save changes a rate of one that stays on sale, by the newest agreement both signed, whatever waits beside it. On commission no rate is a signed one (`partnership.rate_basis`), and `partners/[id].patch.ts` refuses to change that basis while `signedOnSale()` names something. `applyChange()`, a partner's own written change, doesn't ask; publishing it again later does.

**The paper one's day** is written by `partners/[id].patch.ts` alone: two-step sign-in, a real day, never one to come. The gate leaves one to come out as well.

**Its photo or scan (#1436, D538)** is `partnership.agreement_file_id`, a file of the host's own, written by the same route with two-step sign-in. `copyNeeded()` (`layers/catalogue/shared/utils/paperCopyRules.ts`, pure) says whether one is needed: `partnership.paper_copy` when a sys-admin set it, else `PAPER_COPY_RULES` for `partner_profile.partner_type`. Three places ask it:

- the save, under the agreement's lock, only when the day or the copy changes, so a day from before never stops another save;
- the gate (`withoutCopy()`), for a product going on sale;
- System → Agreements (`copiesMissing()`), for the list.

`PUT /api/host/:slug/partners/:id/paper-copy` `{ own, was, reason }` sets the exception: sys-admins with two-step sign-in, kept in `setting_change` under `partnership.paper_copy@<id>`. Files refuses to archive a copy that is on an agreement, under the file's own lock, which the save takes too. A partner's kind is the host's to change, but not from one that is asked for a copy to one that isn't: only a sys-admin's save does that. The event log has the kind before and after.

## Routes

| Route | Who |
| --- | --- |
| `GET`, `POST /api/scout/:slug/prospects/:id/agreement` | the scout whose prospect it is; the request carries no words |
| `GET /api/agreement/:token`, `POST …/code`, `POST …/sign` | public, by the link; limits by address and by link |
| `GET /sign/copy/:token` | public, by the link in the text |
| `GET /api/admin/agreements`, `…/:id`, `…/:id/pdf` | sys-admins |
| `POST …/:id/countersign`, `…/:id/end`, `…/:id/copy`, `PUT …/scouts/:id` | sys-admins with two-step sign-in |

## Events

`agreement.opened`, `.code_sent`, `.code_wrong`, `.refused` (one of our numbers), `.signed`, `.countersigned`, `.copy_sent`, `.ended` (with `why` and `was`), `.scout_number`, `.read` (who opened one). Platform only, by id: never a name, a number or a code.

## Checking it

`tests/unit/field/agreement.test.ts`; `scripts/agreement-check.mjs` (smoke: payments, and lighthouse-trips, where `KEEP_SIGN=1` leaves one open for Lighthouse; it answers as the SMS company, and as Resend with `RESEND_BASE_URL`; `SHOTS=<folder>`); `one-way-doors.test.ts`; `scripts/rls-cross-tenant.mjs`.
