# 43 Partner logins

Decisions D168 and D169 (#64). A partner organisation's members sign in to the back office (partner mode, D36), answer the stops they're asked to confirm, and see their trips, payouts and statements. The manual is `docs/manual/23-partners.md`; the design is the "Partner logins (#64)" row of the design canvas.

## Who

`requirePartnerAccess()` (`layers/booking/server/utils/partnerPortal.ts`): the organisation in the URL must be a partner (404 otherwise); the caller must be a member, or a sys-admin who then only reads (403 otherwise). `canAnswer` is the member's role `owner` or `admin`. Partner logins are ordinary Better-Auth users who are members of the partner organisation (System → Organisations invites the owner, D24).

## Data

| Column | What |
| --- | --- |
| `booking_line.supplier_organization_id` | The partner who supplies the stop (already there); indexed with `on_date` (`booking_line_supplier_idx`) for the partner's lists |
| `booking_line.partner_reason` | Why the partner said no: `full`, `closed`, `too_many`, `other` (`PARTNER_REASONS`); null for staff's answers and timeouts |
| `booking_line.partner_notified_at` | When nothing was left to try for the partner's notice of the ask (#1007, D462); each message has its row in `message_log` (`partner_ask`) |

Migration `0046_partner_logins.sql` only adds.

## What a partner sees

`partnerStops()` reads lines they supply on another organisation's bookings, leaving out bookings that aren't real yet (`requested`, `quoted`, `awaiting_payment`, `expired`) and cancelled or refunded ones with no successful payment. `partnerTripState()` (`layers/booking/shared/utils/partnerPortal.ts`) gives each one its state or hides it. Each stop carries the code, host, label, day, time, units, `unitNetPesewas`, `toPartnerPesewas` (`toPartnerPesewas()`), the booking mode, `partnerDueAt` and the state: no contact, no guest price, no margin.

| Route | What |
| --- | --- |
| `GET /api/partner/:slug/home` | `asks` (to answer and not past the deadline, soonest first), `comingUp` (booked or said yes, today and the 6 days after), `owedPesewas` (partner payouts not paid), `affiliateOwedPesewas` (its affiliate payouts not paid, null when it isn't an affiliate, #648, D284), `canAnswer` |
| `GET /api/partner/:slug/trips?when=upcoming\|past` | Stops from today on (up to 300), or before today, newest first (100) |
| `GET /api/partner/:slug/money` | Payouts from every host (reference only once paid), and each host's months with a statement. `affiliate` is null unless an `affiliate` row has this organisation as its `partner_organization_id` (#610, D228); then it holds the affiliate payouts (`payout.affiliate_id`), apart from the partner payouts, with their own owed total, the earnings not yet on a payout (`waitingPesewas`), earnings marked paid by hand (`paidByHand`: one row per payment, on no payout; #648, D284) and each host's months with an affiliate statement |
| `GET /api/partner/:slug/statement?host=&month=&format=` | `partnerStatement(host, partner, month)` (D124) as CSV or PDF; 404 for a host they don't supply. With `&affiliate=<id>`, `affiliateStatement()` (D228) for an affiliate that is this organisation (`ownAffiliate()`); 404 for any other |
| `POST /api/partner/:slug/lines/:id/answer` | `{ answer: 'accept' }` or `{ answer: 'decline', reason, confirm: true }`; owners and admins |
| `GET /api/partner/:slug/payout-details` | Where the partner is paid: network and last three digits, any wait after a change, `canEdit`, `twoStep` (#67, D290) |
| `PUT /api/partner/:slug/payout-details` | Sets it: owners and admins with two-step sign-in, only while payouts are on (`38-payouts.md`) |

## Answering

The route finds the line by id among the partner's own (`partnerLine()`; 404 otherwise), refuses a line already answered or a booking not `awaiting_partner` (409), then calls `answerLine()` (`partnerAnswers.ts`) with `supplierOrganizationId`, `lineId` and `partnerReason`. `answerLine()` checks the supplier, the `awaiting_partner` status and the deadline again under the booking's lock, so a partner can't answer before payment or after the deadline even in a race (409). Answers and the timeout job find the line by id; a lookup by product (the host's route) takes the line still waiting first (#506). Yes and no then work exactly as staff's (D80): a no cancels the booking, gives its places back and refunds every payment in full after the commit. The audit row says `by: partner` and the reason. No two-step sign-in for a partner's no (D168).

## The notice

`notifyPartnerAsks()` runs at the start of the `bookings.partner-timeouts` job (every minute, `layers/booking/server/plugins/partnerTimeouts.ts`); a failure is logged and never stops the timeouts. It takes up to 200 asked lines on `awaiting_partner` bookings, supplied by a partner other than the host, whose deadline hasn't passed and that haven't been told. Each message has its own row first and goes once (`emailOnce()`, `phoneOnce()` in `sendOnce.ts`, D398), so two instances tell once:

- **Email** to the partner's owners' and admins' addresses through `resendInstance` (outbox, D88), idempotency key `partner-ask-<line id>`. Not sent without `NUXT_APP_NOTIFY_EMAIL`, `NUXT_PUBLIC_BRAND_NAME`, `NUXT_PUBLIC_SELLER_NAME` and `NUXT_APP_URL` (`receiptSettings()`).
- **WhatsApp** to `partner_profile.whatsapp_contact` first while it is on, with Yes and No (#507, D301, `docs/code/58-whatsapp.md`); the SMS below goes only if that didn't reach.
- **SMS** to `partner_profile.whatsapp_contact` through `sendSms()` (outbox, D102), in GSM characters (`gsmText()`).

The text is `askNotice()`: stop, day, time, units, what they're paid, the deadline in Ghana time ("14:30 today", "10:00 tomorrow"), the link to their To answer page (`/admin/<partner>/partner`), and that no answer counts as no. It is audited `partner.ask_told` with each channel's result (`sent`, `held`, `not_configured`, `no_address`, `failed: …`), never an address. One left out by a stop or a refusal is tried again (`messageState()`), and `partner_notified_at` is set when nothing is left to try. When nobody has it after an hour, or half the time that was left (`callSoon()`), `raiseUntold()` tells a person to call them (`untold:partner_ask:<line>`). Today lists the ask for staff meanwhile (D104).

## Pages

`layers/booking/app/components/PartnerHome.vue` (Home and To answer), `layers/booking/app/pages/admin/[tenant_slug]/partner/{index,trips,money}.vue`. The dashboard's Home shows `PartnerHome` for a partner-only organisation. The menu (`layers/shell/app/layouts/admin.vue`) shows Trips and Your money for a partner, plus To answer when the organisation is a host too; pages under `/admin/<org>/partner` are in partner mode either way. Home refetches every minute and the countdown moves every 30 seconds; once an ask's time is up its buttons go.

## Its listings, photos, days and closed dates

In the catalogue layer: listings (#138, D292), photos ([10 Files](10-file-management.md), D324), days and closed dates ([23 Catalogue admin](23-catalogue-admin.md), D325).

## Checks

`tests/unit/booking/partner-portal.test.ts` (states, amounts, the deadline in words, the reasons against the migration, the notice and its SMS length); `scripts/partner-portal-check.mjs` (smoke step "partner logins": signed out, a member, the ask and what it hides, the notice once and held, yes, no with its reason and confirm, before payment and cancelled unpaid, after the deadline, the same stop on two days, Trips, Your money, statements, a partner that is also an affiliate (#610), the pages); `scripts/api-cross-tenant.mjs` (another organisation's partner pages are 403; a partner answering another partner's stop is 404).
