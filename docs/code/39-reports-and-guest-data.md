# 39 Reports and guest data

Decision D125 (#47, #348). The manual is `docs/manual/19-reports-and-guest-data.md`.

## Monthly totals

`monthlyTotals(orgId, { from, to })` (`layers/booking/server/utils/monthlyTotals.ts`) runs one query over the host's own rows. Each figure is dated by its own date, as UTC (Accra is GMT):

| Figure | Source |
| --- | --- |
| bookings, guests | `booking.created_at`, bookings with a `payment` in `success` |
| takings | `payment.paid_at`, status `success` |
| refunds | `payment_refund.updated_at`, status `processed` |
| partners owed | `payout_item.on_date` (#46, `code/38-payouts.md`) |
| partners paid | `payout.paid_at`, status `paid`, its items |

Grouped by `booking.theme_slug`. `totalsRows()` (`layers/booking/shared/utils/totals.ts`, unit-tested) adds the Paystack fee estimate (`PAYSTACK_FEE_GH`, 1.95% of takings, per row) and `kept` (takings − refunds − fees − partners owed). It puts each month's `all` row first, zeros included, and `totalsCsv()` gives the CSV. The route is `GET /api/host/:slug/reports/monthly` (members; `monthSpan()` allows at most 24 months). The page is `layers/booking/app/pages/admin/[tenant_slug]/reports.vue`.

## Guest data

`layers/booking/server/utils/guestData.ts`:

- `guestKey(q)`: a phone number through the booking's `normalisePhone()` (+233…), or an email in lower case.
- `matches()`: bookings whose contact or whose `booking_payer` carries it (`organiser` tells which), and `interest_signup` rows, leaving out rows already forgotten. `live` marks a booking still to come (an open status and a trip day today or later).
- `findGuest()`, `exportGuest()` (audited `guest.exported`) and `forgetGuest()` (audited `guest.forgotten` with `FORGOTTEN_FIELDS`). Forgetting is refused while a booking is `live`, and when the counts differ from what the page showed.

Forgetting updates and never deletes:

- the organiser's bookings: `contact_name` 'Forgotten guest'; `contact_phone`, `contact_email` and `quote_note` null; `forgotten_at`; all their payers' name, phone and email null;
- another person's booking: only the matching payer row;
- sign-ups: name, phone and email null; `forgotten_at`.

Migration 0037 lets the contact checks pass for a forgotten row.

| Route | Who |
| --- | --- |
| `POST /api/admin/guests/find` `{ q }` | sys-admin |
| `POST /api/admin/guests/export` `{ q }` | sys-admin with two-step sign-in |
| `POST /api/admin/guests/forget` `{ q, expect: { bookings, signups } }` | sys-admin with two-step sign-in |

They are POSTs, so a phone or email never sits in an address. The page is System → Guests and data (`layers/booking/app/pages/admin/[tenant_slug]/system/guests.vue`). A receipt for a forgotten booking finds no address and is `no_address`.

## Checks

`tests/unit/booking/totals.test.ts`; `scripts/guest-data-check.mjs` (smoke step "A guest's data, forgetting a guest, and the monthly totals"); `scripts/api-cross-tenant.mjs` (another host's totals 403, guest routes 403 to hosts).
