# 20 Catalogue schema and seeds (slice 1, issues #22 to #24)

The tables that hold what the site sells: themes, policy presets, partners, products and their schedules. Schema in `server/database/schema/catalogue.ts` and the agreement columns on `partnership` in `organization.ts`; migration `supabase/migrations/0011_catalogue_schema.sql`.

## Who owns what (D24)

| Table | Owner | Who can read it through RLS | Notes |
| --- | --- | --- | --- |
| `theme` | Platform | Everyone, signed in or not | Loaded from `seeds/themes.json` by slug. Bundle and add-ons name product slugs, resolved inside the host that sells them |
| `policy_preset` | Platform | Everyone | Refund tiers, deposit %, balance days, free date changes, wording; `uses_partner_terms` for Partner-run (migration 0012). Bookings copy the preset they were sold under (slice 3) |
| `interest_signup` | Platform | Nobody (no policy) | Guest contact details. Only the server reads them; never logged |
| `theme_draft`, `theme_version` | Platform | Nobody (no policy) | A theme's unpublished edits, and every version published from System → Themes (migration 0035, #124, D121). A theme with a version is no longer overwritten by the seed (D120) |
| `platform_setting` | Platform | Nobody (no policy) | Settings 82Brands tunes without a release, by key (migration 0017, #216): `stay_suggest.weights`. Only sys-admins change them, through `/api/admin` routes that audit every change |
| `partnership` | Host and partner | Members of either | Now also holds the agreement terms (D8, D9): rate basis, commission %, rates fixed until, the partner's own hours to answer (`answer_hours`, null for the host's window, D280; `confirmation_window_hours` is unused), cancellation scale, guest-data days (30), the copy of a paper agreement and whether this one needs it (`agreement_file_id`, `paper_copy`, null for its kind's answer, #1436), "rates are estimates" flag |
| `partner_profile` | The partner organisation | Its members, and members of every host it supplies | Type, WhatsApp contact, licence and insurance files with expiry dates, Schedule B files, payout method, the gateway's recipient and subaccount codes, and the account's network and last three digits (never an account or phone number, #67), status |
| `product` | The host that lists it (`organization_id`) | The host's members and the supplier's members | `supplier_organization_id` is the partner, or the host itself for its own stays |
| `partner_listing` | The host it was sent to (`organization_id`) | The partner's members; the host's members once it isn't a draft | What a partner wrote for one experience, or a change to a product (`details`, and `base`, the product when the change was started), and the host's answer (migration 0090, #138, D292). `partnerListings.ts` writes the product when one is accepted |
| `org_application` | The organisation applying | Its members | A business that signed itself up (migration 0089, #68, D291; `code/15`) |
| `schedule_rule` | The product's host | The host, and the product's supplier | Days of the week, start times (Ghana time), capacity per slot, valid from and to; `min_nights` (null or 1 to 30) for stays arriving on those days (migration 0016, #215) |
| `schedule_exception` | The product's host | The host, and the product's supplier | A closed date or a changed capacity, one per product per day |
| `slot` | The product's host | The host, and the product's supplier | One departure, or one night of a stay, per product, date and start time ('' for all day), with capacity, closed, held and booked (migration 0018, #34). Made from the rules and exceptions for the next 120 days by the `slots.sync` job; holds and bookings count against it from slice 3 |

Tenants never write through RLS: every policy is `FOR SELECT`. The server writes with the owner connection after `requirePermission()` (docs/code/16). Writing policies come only if a tenant connection ever needs to write.

## Rules the database enforces

These hold even if application code has a bug:

- **Same organisation.** `schedule_rule` and `schedule_exception` point at `(product_id, organization_id)`, so a schedule can't be filed under a different host from its product.
- **Right partnership.** A partner's product points at `(partnership_id, organization_id, supplier_organization_id)` on `partnership (id, host, partner)`. Host B can't list a product under host A's partnership. A partner's product needs a partnership; a host's own product has none.
- **Publishing checks (D2, D7).** A product can't be `published` without a written rate, terms on file, a test date, a guest price, and (for water and tour products, `needs_licence`) the operator's licence on file. Since #136 (D166) the server sets `licence_on_file` from `required_checks`: true only when every required partner check is on file and in date.
- **Partners' listings (#138).** `partner_listing` points at `(partnership_id, organization_id, partner_organization_id)` and `(product_id, organization_id)`, and a product has at most one open change.
- **Partner checks (#136, D166, D167).** `partner_check` (host-owned, RLS: the host's members read; only the server writes): `organization_id` (the host), `partnership_id` and `partner_organization_id` (a composite key to the partnership, so it can only be filed under that partnership's host), `kind` (six kinds, a check constraint matching `CHECK_KINDS`), `checked_on`, `expires_on` (not before `checked_on`), `file_id` (a composite key to `file (id, organization_id)`: a document from the host's own store, #267), `note` (staff only, 300 characters), `checked_by`, `archived_at`/`archived_by` (never deleted). `product.required_checks` is a `text[]` of those kinds (check constraint). The nightly job `catalogue.partner-checks` (00:20 Ghana time) unpublishes products whose required checks are not all in date (D167).
- **Cars for hire (#1118, D527).** `vehicle` and `vehicle_paper` belong to the host or partner that runs the car (RLS: its members read; only the server writes). The database refuses the same plate twice on one list, a price with two ways in it, and a paper on another organisation's car or from another's files. `product.from_fleet`: a transfer priced by the car whose places are its supplier's cars that can go (`97-fleet.md`).
- **The price of a ride (#1121, D531).** `ride_terms` is one row an owner: where its cars start, how far they go, the empty kilometres and fixed prices, with a partner's change waiting in `asked` (RLS: its members read; only the server writes). `product.trip_priced` needs `from_fleet`: each booking is priced from the owner's cars and the road, and `booking_line.trip` keeps where, how far and who measured it (`98-ride-prices.md`).
- **Which car is coming (#1123, D533, D534).** `ride_car` is an owner's choice for one of a booked ride's cars on one day, or its question to the guest: the car, who drives, and for a smaller one what its owner is paid and the guest gets back. One standing row a car of the ride (a unique index while `ended_at` is empty). No RLS policy: it holds a driver's number, so only the server reads it. A car that has been on one can't be deleted, only retired.
- **Sane values.** Money is non-negative integer pesewas; minimum guests at least 1 and not above maximum; days of the week 0 to 6; known values only for kinds, statuses, price bases and booking modes.

What the database does **not** check, and the server must: guest terms never more generous than the partner's (D9, slice 2 pricing engine); the guest price comes from the engine, never the browser.

## Money and prices

All amounts are integer pesewas. `net_rate_pesewas` (net-rate basis) or `public_price_pesewas` plus `commission_percent` (commission basis) come from the partner's Schedule A. `markup_percent` defaults to 15 (TRD). `guest_price_pesewas` is written by the pricing engine when the price is set, changed or worked out again (D326, D327). `rate_is_estimate` stays true until Build and Operations has a written rate (15 January for the launch partners).

## Not in this migration

Slot, hold, itinerary, quote, booking, booking line, payment, payout, guest, message and review arrive with the slice that first uses them (slots in slice 2, booking and payment in slice 3, messages in slice 4), under the same rule: `organization_id` plus RLS on membership. Two checks stop a table arriving without it:

1. `tests/unit/schema/rls-coverage.test.ts` fails if any table with `organization_id` has no `ENABLE ROW LEVEL SECURITY` in a migration, if a catalogue policy allows writes, or if `interest_signup` is granted to `anon` or `authenticated`.
2. `scripts/rls-cross-tenant.mjs` runs in the smoke test. It builds two hosts and a partner in one transaction, reads every catalogue table as each member, tries the mixed-organisation inserts above, and rolls everything back. Add each new tenant table to its `expected` list (issue #74).

Run it locally against a throwaway database:

```powershell
$env:NODE_ENV="test"; $env:NUXT_DATABASE_URL="postgres://…/scratch"; node scripts/rls-cross-tenant.mjs
```

Never point it at Supabase production: it refuses `NODE_ENV=production`, and although it rolls back, it writes inside the transaction.

## Later additions

- `product.delivers_photos` (boolean, default false, migration 0072, #587): the partner is the trip's photographer; on a booking made from a shared plan it adds a set to the group's album from its portal (`docs/code/49-memories.md`).
- `product.show_places` (boolean, default false, migration 0013, #179): whether guests see places per departure on the experience page. Days and start times are always public.
- **Slots (#34):** `slotsFor()` (`layers/catalogue/shared/utils/slots.ts`) turns rules and exceptions into what each of the next `slotDays` (120 by default, System → Bookings, #657) should hold: a slot per start time on the rule's days and dates, the exception's places on a changed day, closed (not removed) on a closed day. `slotChanges()` compares with what's there: insert new, update capacity or closed, delete leftovers with no holds or bookings, close leftovers that have them. `syncSlots()` (`layers/catalogue/server/utils/slotSync.ts`) applies it per product in one transaction. The pg-boss queue `slots.sync` runs it for every product at start and nightly at 02:15 Ghana time, and for one product when a rule or closed date is added or removed in the back office (`queueSlotSync`; done at once if the worker isn't running). Layers register queues on the `pgboss:ready` hook (`server/plugins/pgboss.ts`).
- `product.min_nights` (smallint 1 to 30, default 1, migration 0016, #215, D47): a stay's fewest nights whatever the arrival day; a schedule rule's `min_nights` can ask for more on its days. `minNightsOn()` in the quote engine takes the larger.
- Stay rates (migration 0083, #209, D313): `product.weekend_rate_pesewas` and `peak_rate_pesewas` (in the product's own basis) with their `_guest_price_pesewas`, written only by the pricing engine on save; `weekend_nights` (smallint[], `{5,6}`), `peak_dates` (jsonb `[{ from, to, name }]`, first and last night included) and `peak_min_nights`. The database refuses rates on a product not priced by the night, a rate without its guest price, and a weekend or peak price below the weekday price. `booking_line.night_rates` keeps the nights by rate as priced and `net_pesewas` the partner's total when rates differ (else units × `unit_net_pesewas`: read it through `lineNetPesewas()`). The seed fills the test units that have `rates` only until someone saves their rates in the back office.
- `product.part_of_product_id` (migration 0101, #274, D314): the whole a stay is part of (F5a → F5). A composite key keeps both with one host (`ON DELETE RESTRICT`: a whole with parts can't be deleted from under them), a check keeps it to stays priced by the night and off itself; the product PATCH route refuses another supplier's stay, a whole that is itself a part, and a stay with parts becoming one. What's sold on a night is read with `readStaySpace()` (docs/code/34, Rooms that share a space), never from one slot alone.
- `product.place_town`, `place_region`, `place_country` (two letters), `place_label` (text, null until set, #1270, D467): the pin's place in words, the host's own. `organization` has the same with `place_lat` and `place_lng`, both or neither. For stays and experiences by place (slice 2); nothing writes them yet. `place_answer`, `road_time` and `place_use` are the place service's ([79](79-places.md)): platform tables, RLS on with no policy.
- `product.stay_fit` (jsonb, null until set, migration 0015, #207, D46): for stays, `{ suits: occasion slugs, feel: [quiet|lively|romantic|family|group|solo|work], band: light|middle|treat, together: key|null, comfortableFor?: number, adultsOnly?: true, cots?: number }`. `adultsOnly` and `cots` (#866, D375) say who may stay: `takesChildren()` leaves an adults-only stay out when children are coming, and `stayRules()` is all of the fit any public answer carries. `comfortableFor` (#214) is how many it suits when fewer than `max_guests` sleeps: F5b sleeps 4 with its sofa bed and suits 2. Units at one place that can be booked together for a group share `together` (Senchi's flats: `senchi-retreat`). Read by `GET /api/stays/suggest`; with no band, `bandOf()` works one out from the price a guest a night (up to GH₵400 light, up to GH₵900 middle). Set on the stay's page, **Who it suits** (#208, D263), checked by `cleanStayFit()`; `stayOptions.ts` reads `together` as supplier and key, so a key joins one supplier's units only; `{}` means emptied on purpose, so the test seed (which fills only a null fit) leaves it alone.
- `product.photos` (jsonb, null until set, migration 0014, #193): photos by link, and since #744 a partner's uploads, `{ src, alt, credit? }`, the first is the cover. Null means never set, so the stock seed may fill it; `[]` means none on purpose. The admin page sends `photos` only when they changed. Checked by `cleanPhotos()` (`layers/catalogue/shared/utils/photosCheck.ts`): https links or uploads it already has, alt text 3 to 200 characters, up to 6, no repeats. `photo_file_ids` is unused (uploads became `product_photo`).
- `product_photo` (migration 0109, #744, D324): a photo a partner uploaded: the listing, the partner, the host, who uploaded it. Its address in `product.photos` and in a listing's `details.photos` is `/api/photos/<id>/1600.webp`. RLS: the partner's members; the host's once the listing was sent.
- `schedule_exception.closed_by_organization_id` (migration 0110, #745, D325): the partner that closed the date itself; null for the host's. A day with other places keeps them in `capacity` while the partner has it closed.
- Schedule rules: one rule per weekday for overlapping dates, checked by the API (`clashingRule`, #178), not the database, so existing duplicates on live don't block the migration. Remove them by hand.

## Migration notes

- Drizzle generated the `partnership (id, host, partner)` unique constraint after the foreign key that needs it; it was moved up by hand. After any `db:generate`, run the migrations on an empty database before opening the pull request (docs/learnings.md).
- Additive only: new tables, new nullable or defaulted columns on `partnership`. Running code keeps working before and after.

## Seeds (#23, #24)

`scripts/seed-catalogue.mjs` loads three files in one transaction. It runs after every migration on `develop` (`migrate.yml`) and twice in the smoke test, where the second run must create nothing.

| File | What | How it loads |
| --- | --- | --- |
| `seeds/themes.json` | The 10 themes (#20, `code/19-themes-seed.md`) | Upserted by slug: **the repository wins**. Change wording in the file, not the database |
| `seeds/policy-presets.json` | Day trip, Standard, Team quote, Group stay, Partner-run (PRD, D9, D14) | Upserted by slug. Bookings copy their preset, so an edit never changes a sold booking |
| `seeds/partners.json` | Senchi Retreat (host, slug `senchi`) and the five launch partners (D3), their profiles, partnerships and draft products | **Created only if missing.** Once seeded, partners and products belong to the admin (#28); the script never overwrites them. Don't change a seeded organisation's slug, or the next run creates a second one |

| `seeds/test-stays.json` | Three made-up lodges named "Test lodge: …", each with one published stay, for testing the Stays door (#203): Riverside room (2 a room, on request, any night), Hilltop chalet (4 a chalet, instant, Friday and Saturday nights only, 2 chalets), Family room (3 a room, on request, every night but 31 December, 4 rooms). Guest prices are the pricing engine's at 15% (a test checks them) | **Each lodge added once, published, only until `stockUntil`** (8 February 2027); never changed afterwards, so edit or unpublish them in the admin. The one exception (#228): a product whose photos are still exactly the first ones from the seed files gets the rest added, so older databases get the photo grid; once photos are set in the admin, the seed leaves them alone. Gone with the database truncate before go-live; delete the file with the stock photos (#50) |
| `seeds/test-stays.json` → `hostUnits` | Senchi Retreat's own units as test stays (#207, D46): F1 (sleeps 8), F2 and F3 (2 each), F4 (2), F5 (6, suits 4) with its parts F5a (2) and F5b (4, suits 2) (`partOf`, #274), supplied by the host itself (no partnership), instant, one of each every night, with a `fit` each (all `together: senchi-retreat`). F2, F3, F4, F5a and F5b at the brief's GH₵600 net; F1 and F5 estimates. `retiredUnits`, the two F4 units these replaced, come off sale in the run that adds F5 | Same as the lodges: each added once, only until `hostUnitsUntil` (1 January 2028: the flats stay test listings until then, D313). All but F1 carry weekend and peak rates (`rates`). The seed also fills `stay_fit` on every test stay where it was never set |
| `seeds/stock-photos.json` | Stock photos for testing (#193), Unsplash links with alt text and credits | **Only on Senchi Retreat's products whose photos were never set** (null), and only until `stockUntil` (8 February 2027). Never replaces photos set in the admin. Delete the file when real photos come in (#50) |

**Rates are estimates.** Every seeded product has `rate_is_estimate = true`, and `estimateSource` in the file says where its figure came from: the partner's public prices, or `senchi-brief.md` where the brief already prices the item. A `null` rate means no public price was found, and the partner quotes it. Products stay drafts until the written rate, terms, Josh's test and a guest price are in (the database refuses publishing otherwise). Build and Operations has written rates by 15 January 2027.

| Product | Partner | Estimate (net, per unit) | Source |
| --- | --- | --- | --- |
| Island cruise on the Volta | Dodi World | GH₵350 a person | Published ticket range GH₵250–350 for Ghanaians (Accra Street Journal, Sep 2025); top used |
| Riverside lunch | Afrikiko | GH₵350 a person | Afrikiko day package, option 1 |
| Celebratory riverside lunch | Afrikiko | GH₵450 a person | Afrikiko day package, option 2 |
| Riverside dinner | Afrikiko | GH₵500 a person | Afrikiko meal ticket |
| Return transfer from Accra | Driver (to be chosen) | GH₵1,200 a car | `senchi-brief.md` |
| Simple decorated set-up | Lodge (to be chosen) | GH₵1,200 | `senchi-brief.md` ("from") |
| Celebration cake, group transfer, venue transport, lodge night with breakfast, resort day pass with lunch | — | Quoted | No public price |

Three partners are placeholders (`placeholder: true`: driver, lodge, resort day pass) until Build and Operations signs them. Rename them in the admin when they are chosen. The add-ons photographer, branded banner, food trays and laundry have no partner yet (#94): each has a partner type for when one signs (`PARTNER_TYPES` in `layers/catalogue/shared/utils/partnerTypes.ts`, mirrored by `partner_profile_type_check`, D305). Until then guests are promised nothing: the themes' FAQs don't name them (a unit test fails any seed wording that does), `GET /api/themes/:slug` lists an add-on only once its product is published, and the planner offers only published products. A theme published from System → Themes keeps its own wording, so check it there.

**Tests:** `tests/unit/seeds/catalogue.test.ts` checks the shapes; the PRD and D14 terms; that no preset refunds more than the D9 scale lets us recover, at any notice from 0 to 60 days; that cruise products need the licence; and that every bundle item, add-on and preset a theme names exists.

`product_save_day` (#229, D51): one row per product per Ghana day with `saves` and `unsaves`, written only by `POST /api/saves`; RLS lets the host's and the supplying partner's members read it. No guest, device or address is stored.
