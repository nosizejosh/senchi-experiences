# 20 Catalogue schema (slice 1, issue #22)

The tables that hold what the site sells: themes, policy presets, partners, products and their schedules. Schema in `server/database/schema/catalogue.ts` and the agreement columns on `partnership` in `organization.ts`; migration `supabase/migrations/0011_catalogue_schema.sql`.

## Who owns what (D24)

| Table | Owner | Who can read it through RLS | Notes |
| --- | --- | --- | --- |
| `theme` | Platform | Everyone, signed in or not | Loaded from `seeds/themes.json` by slug. Bundle and add-ons name product slugs, resolved inside the host that sells them |
| `policy_preset` | Platform | Everyone | Refund tiers, deposit %, balance days, free date changes, wording. Bookings copy the preset they were sold under (slice 3) |
| `interest_signup` | Platform | Nobody (no policy) | Guest contact details. Only the server reads them; never logged |
| `partnership` | Host and partner | Members of either | Now also holds the agreement terms (D8, D9): rate basis, commission %, rates fixed until, confirmation window (4 h), cancellation scale, guest-data days (30), signed agreement file, "rates are estimates" flag |
| `partner_profile` | The partner organisation | Its members, and members of every host it supplies | Type, WhatsApp contact, licence and insurance files with expiry dates, Schedule B files, payout method and the gateway's recipient code (never an account or phone number), status |
| `product` | The host that lists it (`organization_id`) | The host's members and the supplier's members | `supplier_organization_id` is the partner, or the host itself for its own stays |
| `schedule_rule` | The product's host | The host, and the product's supplier | Days of the week, start times (Ghana time), capacity per slot, valid from and to |
| `schedule_exception` | The product's host | The host, and the product's supplier | A closed date or a changed capacity, one per product per day |

Tenants never write through RLS: every policy is `FOR SELECT`. The server writes with the owner connection after `requirePermission()` (docs/code/16). Writing policies come only if a tenant connection ever needs to write.

## Rules the database enforces

These hold even if application code has a bug:

- **Same organisation.** `schedule_rule` and `schedule_exception` point at `(product_id, organization_id)`, so a schedule can't be filed under a different host from its product.
- **Right partnership.** A partner's product points at `(partnership_id, organization_id, supplier_organization_id)` on `partnership (id, host, partner)`. Host B can't list a product under host A's partnership. A partner's product needs a partnership; a host's own product has none.
- **Publishing checks (D2, D7).** A product can't be `published` without a written rate, terms on file, a test date, a guest price, and (for water and tour products, `needs_licence`) the operator's licence on file.
- **Sane values.** Money is non-negative integer pesewas; minimum guests at least 1 and not above maximum; days of the week 0 to 6; known values only for kinds, statuses, price bases and booking modes.

What the database does **not** check, and the server must: guest terms never more generous than the partner's (D9, slice 2 pricing engine); the guest price comes from the engine, never the browser.

## Money and prices

All amounts are integer pesewas. `net_rate_pesewas` (net-rate basis) or `public_price_pesewas` plus `commission_percent` (commission basis) come from the partner's Schedule A. `markup_percent` defaults to 15 (TRD). `guest_price_pesewas` is written by the pricing engine when the product is saved. `rate_is_estimate` stays true until Build and Operations has a written rate (15 January for the launch partners).

## Not in this migration

Slot, hold, itinerary, quote, booking, booking line, payment, payout, guest, message and review arrive with the slice that first uses them (slots in slice 2, booking and payment in slice 3, messages in slice 4), under the same rule: `organization_id` plus RLS on membership. Two checks stop a table arriving without it:

1. `tests/unit/schema/rls-coverage.test.ts` fails if any table with `organization_id` has no `ENABLE ROW LEVEL SECURITY` in a migration, if a catalogue policy allows writes, or if `interest_signup` is granted to `anon` or `authenticated`.
2. `scripts/rls-cross-tenant.mjs` runs in the smoke test. It builds two hosts and a partner in one transaction, reads every catalogue table as each member, tries the mixed-organisation inserts above, and rolls everything back. Add each new tenant table to its `expected` list (issue #74).

Run it locally against a throwaway database:

```powershell
$env:NODE_ENV="test"; $env:NUXT_DATABASE_URL="postgres://…/scratch"; node scripts/rls-cross-tenant.mjs
```

Never point it at Supabase production: it refuses `NODE_ENV=production`, and although it rolls back, it writes inside the transaction.

## Migration notes

- Drizzle generated the `partnership (id, host, partner)` unique constraint after the foreign key that needs it; it was moved up by hand. After any `db:generate`, run the migrations on an empty database before opening the pull request (docs/learnings.md).
- Additive only: new tables, new nullable or defaulted columns on `partnership`. Running code keeps working before and after.
