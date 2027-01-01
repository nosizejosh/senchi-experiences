# 39 Reports and guest data

Decision D125 (#47, #348). The manual is `docs/manual/19-reports-and-guest-data.md`.

## Monthly totals

`monthlyTotals(orgId, { from, to })` (`layers/booking/server/utils/monthlyTotals.ts`) runs one query over the host's own rows. Each figure is dated by its own date, as UTC (Accra is GMT). Takings are what came in, so a payment held for a refund or a weather change's other parts (`refund_held_at`, D268, D288) counts on its day and its refund on its own:

| Figure | Source |
| --- | --- |
| bookings, guests | `booking.created_at`, bookings with a `payment` in `success` or a `bank_transfer` in |
| takings | `payment.paid_at`, status `success`, and `bank_transfer.received_on`, direction `in`, status `received` (#726, D319) |
| of it, by bank transfer | the second half of takings (`transfersPesewas`) |
| of it, by gift card (#802, D370) | payments with method `gift_card` (`giftCardsPesewas`) |
| refunds | `payment_refund.processed_at` (set once by `settleRefund`, migration 0038; older rows `updated_at`), status `processed`, and `bank_transfer.received_on`, direction `out`, status `received` (a payback, D287) |
| partners owed | `payout_item.on_date` (#46, `code/38-payouts.md`) |
| partners paid | `payout.paid_at`, status `paid`, its items |
| affiliates owed (#609, D264) | `affiliate_earning.on_date` on the host's bookings, on a payout or not (earnings join a payout only above the smallest monthly payout, so counting only those on a payout would leave a month's cost out of kept for good) |
| affiliates paid | `affiliate_earning.paid_at`, status `paid` (an earning follows its payout's date; one marked paid by hand carries its own) |
| host owed, host paid (#730, D328) | the same two for the host's own stops (`payout_item.gross_pesewas` set) |
| commission (#731, D329) | `payout_item.charge_pesewas` by `on_date`, already off host owed |
| subscription (#731) | `host_charge` by `month`, less what was written off (#806), on the `all` row only; added to kept |

Grouped by `booking.theme_slug`. `totalsRows()` (`layers/booking/shared/utils/totals.ts`, unit-tested) adds the Paystack fee estimate (the fee in force in that month, `feeInMonth()` over System → Payments' history, #659; 1.95% by default, per row, of takings less bank transfers and gift cards) and `kept` (takings − refunds − fees − taxes − partners owed − affiliates owed − host owed + subscription). It puts each month's `all` row first, zeros included, and `totalsCsv()` gives the CSV. The route is `GET /api/host/:slug/reports/monthly` (members; `monthSpan()` allows at most 24 months). The page is `layers/booking/app/pages/admin/[tenant_slug]/reports.vue`. Home counts the same money in: `moneyIn()` (`layers/booking/server/utils/moneyIn.ts`, #802, D370), so a new way for money to come in goes there too.

## Plan it with your group taps

`countGroupTap()` (`layers/booking/server/utils/groupTaps.ts`, #320, D293) adds one to `group_share_tap` (host, day, occasion) when `GET /api/bookings/:code/trip` comes with `tap=1`, which only the button sends (`PlanWithGroup.vue`). It runs after the booking's token is checked, at most once in 10 seconds a booking, and never throws. `groupTaps()` sums it by month for `GET /api/host/:slug/reports/group-taps` (members), shown on Reports. Checks: `trip-companion-check.mjs` (what counts and what doesn't), `rls-cross-tenant.mjs`, `api-cross-tenant.mjs`.

## Guest data

`layers/booking/server/utils/guestData.ts`:

- `guestKey(q)`: a phone number through `normalisePhone()` (`layers/themes/shared/utils/contact.ts`) (+233…), or an email in lower case.
- `matches()`: bookings whose contact or whose `booking_payer` carries it (`organiser` tells which; `payerIds` are their payer rows), and `interest_signup` rows, leaving out rows already forgotten; 409 past 200. On a payer-only booking the contact fields and terms are blanked before anything leaves. `live`: an open status and a last day (trip day plus nights, or a later stop) today or later, or a refund pending. `alsoUsed`: the other phones and emails on their own bookings and sign-ups. Each booking carries `termsVersion` and each sign-up `consentWording` and `consentVersion` (#439, D133; `layers/booking/shared/utils/wording.ts`); forgetting keeps them, as they hold no personal details.
- `findGuest()`, `exportGuest()` (audited `guest.exported`) and `forgetGuest()` (traced `guest.forgotten`; what it clears is `FORGOTTEN_FIELDS`). Forgetting is refused while a booking is `live`, and when the counts differ from what the page showed.
- Requests to join a shared plan (#1130, D428): `matches()` reads `group_ask` by the number's keyed hash, so a no is found after the number is gone. Forgetting deletes a request; a no, or having been taken out, keeps the hash alone until the trip is over, or asking to be forgotten would be the way round it.
- Shared trip plans (#515, D231): `matches()` also reads `group_member` rows with the phone (never by email; never the plan's code or other members), each `live` while the plan's `ends_on` is today or later. The copy adds `sharedPlans` (their name, role, own `group_traveller` row and undeleted comments). Forgetting is refused while a plan is live; after it, `anonymise()` sets the member to "Guest" with no phone or `token_hash`, empties and marks their comments, and names their own list row "Guest" with no note (skips stay), in the same transaction. Retention clears `RETENTION_FIELDS`, without the group fields: plans forget themselves at 60 days (by default) (D160).

Forgetting updates and never deletes:

- the organiser's bookings: `contact_name` 'Forgotten guest'; `contact_phone`, `contact_email` and `quote_note` null; `request_hash` 'forgotten'; `forgotten_at`; the organiser's payer row (number 1) cleared and marked; co-payers untouched;
- another person's booking: only the matching payer rows, cleared and marked (`booking_payer.forgotten_at`);
- sign-ups: name, phone and email null; `forgotten_at`.

Migration 0037 lets the contact checks pass for a forgotten row; 0038 adds `booking_payer.forgotten_at` and `payment_refund.processed_at`. The `guest.forgotten` events are written in the same transaction, one on each booking and one for 82Brands with how many; and the words typed beside those bookings' events go (`forgetWords()`, D426).

| Route | Who |
| --- | --- |
| `POST /api/admin/guests/find` `{ q }` | sys-admin |
| `POST /api/admin/guests/export` `{ q }` | sys-admin with two-step sign-in |
| `POST /api/admin/guests/forget` `{ q, expect: { bookings, signups } }` | sys-admin with two-step sign-in |

**Offers as they booked (#1331, D542).** `matches()` gives each of their own bookings' answer to the box, the copy has it as `offers`, and both ways of forgetting clear the four columns (`FORGET_OFFERS`). Never in a host's data.

**Retention (#433, D134).** `retentionSweep()` in `guestData.ts`, run by the singleton queue `guests.retention` on the 1st of each month at 03:23 Accra time (`layers/booking/server/plugins/retention.ts`, `missed: 'once'`). `contactRows()` reads every unforgotten row with a phone or email: organisers' bookings, payer rows that aren't the organiser's (on any booking, forgotten or not) and sign-ups, each with its day (a booking's last night or stop, a sign-up's `consent_at`) and `live` (an open status with that day today or later, or a refund pending or failed). `guestsOf()` groups rows that share a phone or a lower-cased email, followed to the end (union-find). A guest is forgotten when nothing is live and every day is past the months it was given under (`oldEnough()` and `retentionCutoff()`, `layers/booking/shared/utils/retention.ts`; 24 by default). Each is forgotten in its own transaction: `pg_advisory_xact_lock(hashtext('guests.retention'))`, that guest's rows read again by their contacts and decided again, then the same fields as a request cleared (the organiser's payer row with their booking), with the same `guest.forgotten` events (by the job, `reason: 'retention'`, how many bookings and payers, no contact). A dry run decides and counts only. A repeat sign-up for the same theme renews `consent_at`, `consent_wording`, `consent_version` and offers (`POST /api/interest`).

**How long, as settings (#664, D282).** `RETENTION_RULES` (`layers/booking/shared/utils/retentionRules.ts`, System → Guests and data) holds every period. What was given before a change keeps the period in force then: `retentionEras()` (`layers/booking/server/utils/retentionPeriods.ts`) reads the changes from `setting_change` (`rulesEras()`), and `eraAt()` picks the one for a date. The jobs that delete read it fresh; pages use `retentionOf(madeAt)`, kept 15 seconds. New data with a period goes through one of these, never a number. The privacy notice reads `GET /api/privacy-periods`; `privacyVersion()` names the version, from the words, the periods and the map company places are looked up with (D468); server code asks `privacyVersionNow()`. Checked by `scripts/retention-rules-check.mjs`. Businesses scouts found have theirs in the same card, cleared by the scouts' own job (#1139, `docs/code/74-scouts.md`); `findGuest()` and `exportGuest()` include one that carries the number.

| Route | Who |
| --- | --- |
| `GET /api/admin/guests/retention` | sys-admin: a dry run, counts only, nothing changes (the page's line) |
| `POST /api/admin/guests/retention` `{ confirm: true }` | sys-admin with two-step sign-in: runs it now |

They are POSTs, so a phone or email never sits in an address. The page is System → Guests and data (`layers/booking/app/pages/admin/[tenant_slug]/system/guests.vue`). A receipt for a forgotten booking finds no address and is `no_address`.

## Checks

`tests/unit/booking/totals.test.ts`; `scripts/credit-cancel-check.mjs` (bank transfers in the totals: in, reversed, paid back, another month, their taxes); `scripts/guest-data-check.mjs` (smoke step "A guest's data, forgetting a guest, and the monthly totals"); `scripts/guests-check.mjs` (smoke step "The Guests list groups, counts and searches on real rows", #458: one guest from a phone, an email-only booking and an expired hold, the counts and money read back from the rows, the name from the latest booking, a search typed `024…`, a page past the end); `scripts/api-cross-tenant.mjs` (another host's totals 403, guest routes 403 to hosts); `tests/unit/booking/retention.test.ts` and `scripts/retention-check.mjs` (smoke step "Guests forgotten after 24 months unless they come back").
