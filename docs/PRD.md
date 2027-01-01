# Phase 0 PRD

**Approved version.** Approved by merging the pull request that added it (28 November 2026 draft). Change it only by pull request, with an entry in `docs/decisions.md`. Draft history and comments: the Claude Doc "Senchi Experiences PRD: Phase 0" (https://claude.ai/artifact/QhL8Utpo2JajBvPkx8M9EZ), which now points here.

## Summary

Phase 0 goes live by **28 February 2027**: a mobile-web booking site that sells themed day trips, partner stays and Accra transfers around Senchi and Akosombo, with no Senchi rooms yet. A guest picks an occasion, the site re-skins to it, a guided form builds one itinerary, the guest pays by mobile money or card through Paystack, and confirmations go out on WhatsApp. Josh runs partners, confirmations and payouts by hand from an admin screen.

**Decisions approved 28 November 2026** (logged in `docs/decisions.md` as D1 to D7):

| # | Decision | Choice |
| --- | --- | --- |
| 1 | Brand and domain | A regional brand that can grow beyond Senchi, with Senchi Retreat as the flagship stay. The brand is a config value; working name senchi-experiences until a shortlist is approved. Avoid "Volta Escape(s)": Volta Escape Resort already trades at Old Akrade-Senchi. |
| 2 | Themes at launch | All ten themes exist as data. Seven are bookable: Lake day-out, Romantic weekend, Team day-out, Anniversary or birthday, Graduation, Funeral weekend, Business trip. Three are interest-list pages: Honeymoon, Wellness reset, Diaspora homecoming. |
| 3 | Launch partners | Dodi World (cruise), Afrikiko Riverfront (riverside food), one resort day pass (Royal Senchi or Volta Hotel), one partner lodge, one driver. |
| 4 | Framework and base | Nuxt, starting from NuxtLayersStarter, with FloatIQ's payment service ported in as a payments layer. |
| 5 | Team day-out payment | The site builds a quote; the company pays a 50% deposit through Paystack and the balance 7 days before. No credit terms in Phase 0; companies get an invoice from the booking (D223, D224, #63). |
| 6 | Seller | 82Brands sells and holds the Paystack account until the accountant advises otherwise. The seller's name is a config value. |
| 7 | Licence model | Until the Ghana Tourism Authority answers, the site sells as the booking agent of licensed operators: each item names its operator and shows their terms. |

**Added later on 28 November** (D8 to D10), after Build and Operations' [partner agreement](https://claude.ai/artifact/CGDUncmdyDRuikU9nDT3Zg):

- **8. Listings follow the agreement's rate card.** Each product carries the Schedule A fields: what is and isn't included, meeting point, duration, minimum and maximum guests, net rate (or public price and commission), unit, days and start times, notice needed, and daily slots sellable without asking. On-request asks use the 4-hour confirmation window. Partners keep guest data no longer than 30 days.
- **9. Guest terms never beat the partner's.** No product's guest cancellation terms may be more generous than what that partner's agreement lets us recover. The default is the agreement's scale: nothing back from the partner at 14+ days, 50% at 7 to 13, 100% under 7.
- **10. The site notifies partners automatically.** One-way WhatsApp notices for every sale and request, and a reconfirm reminder 24 hours before. Partners reply to Josh; tap-to-confirm buttons stay in Phase 1.

**Platform, tenants and partners (D24, 29 November).** The site is one app owned by 82Brands, the seller of record. It has three faces: the engine (prices, bookings, payments, jobs), the back office, and the guest site, which installs as a PWA. Businesses take part as organisations:

| Kind | Who | Signs in? | Can see |
| --- | --- | --- | --- |
| Platform | 82Brands staff (role `sys-admin`) | Yes | System areas, every tenant's support view (by impersonation), platform-wide themes and policy presets |
| Host (tenant) | Senchi Retreat first; other retreats and lodges later | Yes: owner, admin or member, by invitation | Only its own products, schedules, partners, bookings and payouts |
| Partner | Dodi World, Afrikiko and the other launch partners | Not in Phase 0 (WhatsApp notices); later by invitation | Later: its own bookings with the hosts it supplies |

A partner is linked to each host it supplies by a partnership record holding the agreement. A business can be both a host and a partner. Tenants join by invitation; self sign-up is a switch (`NUXT_TENANT_SIGNUP_ENABLED`), and a business that uses it applies first: 82Brands approves it before it can sell (D291). Phase 0 builds the screens for one host; the data model is multi-tenant from the start.

**One login, menus by organisation (D25).** Each person has one login. After signing in they see the organisations they belong to, and switch between them; the menu follows the organisation they are in and their role there. Each organisation records what it joined as (platform, host or partner), how (set up with the platform, added by 82Brands, or self sign-up) and when; this never changes. A partner becoming a host later is recorded with its date. A partner's owner or admin can ask to become a host from Settings → Organizations; 82Brands approves or declines in System → Organisations (D291).

## Goals and non-goals

Phase 0 proves people will pay for themed trips from Accra before Senchi has a room to sell.

**Goals**

1. Take real bookings and payments for seven themes by 28 February 2027, from tested partner experiences only.
2. Earn commission and markup on partner products and transfers, with every price traceable to a partner's written rate.
3. Collect a guest list, reviews and first corporate clients ahead of Senchi's opening (April to August 2028 per the build tracker).
4. Keep Josh's weekly effort small: one admin screen, a weekly payout list, no manual price maths.
5. Work on a weak 3G signal: browsing from cache, the plan saved on the phone, and no double bookings or double charges.
6. Be found: every theme and product has its own server-rendered page that Google and AI assistants can read.
7. Keep running costs within 82Brands' budget, about US$15 to 100 a month (estimate from the site plan), never from Senchi build money.

**Non-goals for Phase 0**

- Selling Senchi's own flats.
- An AI chat concierge.
- Partners maintaining their own listings.
- Running anything on the water ourselves.

## Themes at launch

Seven themes are bookable on 28 February 2027 and three take interest sign-ups. Every theme is one data record: look, wording, default bundle, suggested add-ons, policy preset and upsell rule. Adding or switching a theme is an admin edit, not code.

A theme becomes bookable only when every product in its default bundle passes three checks: a written partner rate, the partner's terms on file, and Josh has tested it in person. A bundle can launch with fewer items if one fails.

| Theme | Status | Default bundle (launch partners) | How it is booked | Policy preset | Look |
| --- | --- | --- | --- | --- | --- |
| Lake day-out | Bookable | Return Accra transfer (driver), Dodi island cruise, riverside lunch at Afrikiko | Instant | Day trip | Water blues, sunshine |
| Romantic weekend | Bookable | 2 nights at the partner lodge with breakfast, riverside dinner at Afrikiko, Dodi cruise; Accra transfer optional | Lodge on request; the rest instant | Standard | Warm golds, soft serif |
| Team day-out (10 to 40) | Bookable | Group transfer, resort day pass with lunch (Royal Senchi or Volta Hotel), Dodi cruise as the activity | Quote | Team quote | Clean corporate, company logo option |
| Anniversary or birthday | Bookable | Romantic weekend or Lake day-out, plus a cake and simple set-up on request | As its base bundle; set-up on request | Standard | Guest picks the accent colour |
| Graduation | Bookable | Lake day-out for a family group with a celebratory lunch at Afrikiko | Instant; groups above 10 by quote | Day trip | Bold school-colour accents |
| Funeral weekend | Bookable | Partner-lodge rooms for the family, early breakfasts, transport to the venue | On request; larger groups by quote | Group stay | Quiet black, white and red; no celebratory words or upsells |
| Business trip | Bookable | Midweek nights at the partner lodge with breakfast, Accra transfer | Lodge on request; transfer instant | Standard | Calm, minimal |
| Honeymoon | Interest list | Shown as coming soon; needs a private boat and a massage therapist (Wave 2) | Sign-up only | — | Ivory and blush |
| Wellness reset | Interest list | Shown as coming soon; needs a massage therapist (Wave 2) | Sign-up only | — | Greens and earth tones |
| Diaspora homecoming | Interest list | Shown as coming soon for December 2027 | Sign-up only | — | Kente-inspired accents |

Prices are never typed into a theme. Each product's guest price comes from the partner's written net rate plus markup, or the partner's price plus 15% (the brief's rule). Accra transfers sell at GH₵1,200 a car. Until rates are in writing, every price on this page is an estimate.

The Funeral weekend uses careful, plain wording. The guest chooses how much help they want, and the site shows no add-on offers beyond practical ones (transport, food trays, laundry).

## Guest journeys

Every guest follows one path, from theme choice to review. What differs is how an item is booked: **instant** items confirm on payment, **on request** items wait for the partner, and **quote** bookings start with a price Josh sends. No guest needs an account or password.

1. **Arrive.** From a WhatsApp ad, Google, an AI answer or a shared link such as `/lake-day-out`. The theme page loads server-rendered: a short summary, who it is for, price from, distance from Accra, what is included, the policy, FAQs.
2. **Choose the occasion.** The home page asks one question: escaping or celebrating? (D36). Tapping an answer turns the page to that mood and shows its occasions, or the guest tells the buddy in words or by voice and gets suggestions. Opening an occasion re-skins the site (colours, type, photos, wording) and loads that theme's default bundle.
3. **Guided form.** Four to six screens, one question each, big tap targets: date or dates, how many people, day out or stay, the feel, budget band, must-haves. Answers and the plan are saved on the phone, so a dropped signal loses nothing. In the planner (D40) the feel and budget band are **Spend** (light, middle, a treat) and **Feel** (quiet, lively) taps, or said in words; they pick the stay that fits the occasion, the group and the nights, put a host's units together for a group when one place can't sleep everyone, and respect each stay's minimum nights (D46 to D48).
4. **Shape the itinerary.** The default bundle arrives pre-filled. The guest adds, swaps or removes items. Each item shows who delivers it, its time, its price and an Instant or On request badge. A timeline shows the day or weekend; one total shows what is due now and when the balance is due.
5. **Details and consent.** Name, WhatsApp number, email (optional), party size, special requests. One tick for booking messages on WhatsApp; a separate, unticked box for offers on WhatsApp (built with #1331, D542). A link to the privacy notice and the operator's terms.
6. **Hold and pay.** Submitting places a 15-minute hold on every slot and opens Paystack (mobile money or card). Instant items confirm when payment clears. For on-request items the payment holds the place, the partner is asked, and the guest hears back within the partner's confirmation window (4 hours between 7am and 8pm, otherwise by 10am the next day) or is refunded in full automatically.
7. **Quote path** (team day-outs, groups above 10, funeral weekends). The guest sends the request instead of paying. Josh builds the quote in admin and sends a link on WhatsApp; the guest accepts and pays the deposit (50% for teams) through Paystack.
8. **Confirmation.** A WhatsApp message and an email receipt with the itinerary, the booking code, each operator's name, the meeting point and a link to the booking page. The booking page opens from a one-time link sent to the guest's phone or email.
9. **Before the trip.** The balance request on its due date (7 days before for deposit bookings). Reminders 7 and 2 days before with directions, pickup time and driver contact. The 7-day message offers a short list of extras, except for funeral weekends.
10. **On the day.** The driver's name and number by 08:00, and a WhatsApp line to Josh for anything going wrong.
11. **After the trip.** The next day, a request to rate the trip on the site and leave a Google review. Interest-list guests get a message when their theme opens.

*Diagram in the Claude Doc: booking paths · instant, on request, quote.*

After confirmation every path runs the same way: balance request, reminders at 7 and 2 days, the trip, then a review request. An unpaid hold simply lapses after 15 minutes and frees the slot.

**Changes and cancellations.** The guest asks from the booking page or on WhatsApp; Josh actions it in admin. The refund is calculated from the booking's policy preset as it stood when they paid, and goes back through Paystack. If a partner cancels or the weather stops an activity, the guest chooses a full refund or a free date change.

## Data model

One booking engine owns every price, slot and booking. The theme pages, the guided form, WhatsApp and later the concierge all read from it and write to it. A booking copies its prices and policy when it is paid, so later edits never change what a guest agreed to.

| Record | What it holds | Links to |
| --- | --- | --- |
| Theme | Slug and URL, name, status (bookable, interest list, hidden), look tokens (colours, fonts, photos), wording (headline, summary, FAQs), default bundle, suggested add-ons, upsell rule (normal or none), default policy preset, search fields | Products (bundle and add-ons), policy preset |
| Organisation | Name, slug, kind flags (platform, host, partner), members with tenant roles (owner, admin, member) | Partnerships, everything a tenant owns |
| Partnership | Host organisation, partner organisation, status, signed date; the agreement terms below hang off it | Host, partner, products |
| Partner | The partner organisation's operating details: name, type (cruise, restaurant, resort, lodge, driver, cook), WhatsApp contact, licence and insurance files with expiry dates, signed agreement file, agreement terms (net rate, or public price and commission %; rates fixed to 31 July 2027; 4-hour confirmation window; cancellation scale), Schedule B safety documents, payout method (mobile money or bank, held as a reference), status | Products, payouts |
| Product | Partner, kind (experience, meal, day pass, stay night, transfer, add-on), name, description, photos, price basis (per person, group, car or night), net rate (or public price and commission %), markup, guest price, what is and isn't included, capacity, minimum and maximum guests, notice needed, duration, days and start times, meeting point, daily slots sellable without asking (instant up to that number, on request beyond it), booking mode (instant, on request, quote), partner cancellation window if shorter than the agreement's, checks (written rate, terms on file, tested by Josh, licence for water and tours); for stays, the fewest nights (any arrival day) and who it suits: occasions, feel (quiet, lively, romantic, family, group, solo, work), price band (light, middle, treat), how many it suits when fewer than it sleeps, and a place key for units booked together for a group (D46, D47) | Partner, themes, schedule rules, policy preset |
| Schedule rule | Product, days of the week, start times, capacity per slot, valid from and to; for stays, the fewest nights for arrivals on its days, e.g. 2 from Friday and Saturday (D47); exceptions for closed dates or changed capacity | Product; generates slots |
| Slot | Product, start and end, capacity, held count, booked count. Stays use one slot per night per room type, with the lodge's allotment as capacity | Product, holds, booking lines |
| Itinerary | The guest's plan: a client-made ID, theme, dates, party size, guided-form answers, items with the price quoted. Lives on the phone; sent to the server on submit | Theme, products, slots; becomes a booking |
| Booking | Booking code, itinerary snapshot, guest contact, consent flags, status, policy snapshot, totals (guest price, net cost, margin, fees, levies), deposit and balance due dates, idempotency key, source and campaign | Guest, booking lines, payments, holds, quote |
| Booking line | One item: product, slot, quantity, unit guest price and net cost (copied), partner, line status (pending partner, confirmed, declined, delivered, cancelled) | Booking, slot, partner, payout |
| Hold | Slot, quantity, booking, expires at (15 minutes for mobile money and card), released at | Slot, booking |
| Quote | Requested items, quantities, price overrides with a reason, valid until, sent and accepted dates | Becomes a booking on acceptance |
| Payment | Booking, kind (full, deposit, balance, refund), amount in GH₵, channel (mobile money or card), Paystack reference, status, Paystack event IDs already processed, paid at | Booking |
| Policy preset | Name, payment rule (deposit %, balance days before), refund tiers (days before → % refunded), date-change rule, weather and partner-cancellation wording | Themes, products, bookings (as a snapshot) |
| Payout | Partner, week, delivered booking lines, amount owed, paid date, mobile-money reference | Partner, booking lines |
| Guest | Phone, name, email, consents (booking messages, offers) with dates; no password | Bookings, reviews |
| Message | Channel (WhatsApp, email, SMS), template, booking, delivery status | Booking, guest |
| Review | Booking, rating, text, permission to publish | Booking, guest |
| Interest sign-up | Theme, contact, consent, date | Theme |
| Platform setting | A value 82Brands tunes without a release, by key: the stay suggestions' points (D48), changed by sys-admins in System and audited | Audit log |
| Admin user and audit log | People who sign in: platform staff (`sys-admin`) and tenant staff (owner, admin, member of their organisation); who changed what and when | All records |

**Every record a tenant owns carries its organisation** (D24): partnerships and agreement terms, products, schedule rules, slots, holds, quotes, bookings, booking lines, payments, payouts, messages, reviews and guest records. Database rules let a tenant's staff see only their organisation's rows. Themes, policy presets and interest sign-ups are platform-wide. A booking belongs to the host whose stay or package it is; each line names the supplying organisation (the host itself or a partner), and payouts go to that organisation.

The seller's legal name, brand name, domain, support WhatsApp number and tax settings are site configuration, not records.

## Admin needs

Josh runs Phase 0 from one admin area that works on a phone. The site does the arithmetic; Josh makes the calls and contacts partners.

| Area | What Josh can do | Rule it enforces |
| --- | --- | --- |
| Today | See what needs action: on-request items waiting on a partner (with time left), quote requests, balances due, holds about to lapse, tomorrow's trips | Nothing waits silently: overdue items turn red and message Josh on WhatsApp |
| Partners | Add and edit partners; upload the signed agreement, its Schedule A rate card and Schedule B safety documents; set terms and payout method | Reminder 30 days before a licence or insurance expires; products of an expired partner unpublish |
| Products and prices | Add products; enter net cost and markup and see the guest price; attach the written rate; tick "tested by Josh" | A product publishes only with a written rate, terms on file and the tested tick; water and tour products also need a licence on file |
| Schedules | Enter rules ("Sat and Sun, 10:00, 60 seats"); add closed dates and capacity changes; see a capacity calendar | Slots are generated, never typed one by one |
| Themes | Edit wording, photos, look, default bundle, add-ons and status; preview on a phone | A theme turns bookable only when its bundle has publishable products |
| Bookings | Search and open bookings; mark partner accepted or declined; change dates; cancel; resend messages; add notes | Refunds are calculated from the booking's policy snapshot; overrides need a reason and are logged |
| Quotes | Build a quote from products and quantities; adjust prices with a reason; send the link on WhatsApp | Quotes expire on their valid-until date and release nothing until paid |
| Payouts | Each Monday, a list of what each partner is owed for last week's services and late guest cancellations; mark paid with the mobile-money reference; a monthly statement per partner | Partners are paid within 7 days of the service |
| Reports | Monthly totals by theme: bookings, takings, margin, partner payouts owed, refunds; export as CSV | Totals only, no guest details; Finance writes them to Money OS `hub/experiences` |
| Guests and data | Find a guest; export or delete their data on request; see consent history | Deletion keeps the financial records the law requires, without personal details |
| Interest list | See sign-ups by theme; export | Contact only those who ticked consent |

In Phase 0 the site sends partners one-way WhatsApp notices: each instant sale within minutes (the agreement allows 1 hour), each on-request ask with its reference, and a reconfirm reminder 24 hours before. Partners reply to Josh (or, once WhatsApp is on, tap Yes or No: D301), who records accept or decline; tap-to-confirm buttons come in Phase 1.

## Policies, payments, compliance and quality

Five payment and cancellation presets cover all seven bookable themes, and each is shown in full before the guest pays.

| Preset | Used by | Payment | Cancellation by the guest | Status |
| --- | --- | --- | --- | --- |
| Day trip | Lake day-out, Graduation, single experiences | Pay in full at booking | Full refund to 14 days; half to 7 days; none after. Full refund up to 72 hours before only where that partner's Schedule A row allows it | Changed 28 Nov to match the partner agreement |
| Standard | Romantic weekend, Anniversary or birthday, Business trip | 30% deposit; balance 7 days before | Full refund to 14 days; half to 7 days; none after | From the brief |
| Team quote | Team day-out, groups above 10 | 50% deposit; balance 7 days before | Full refund to 14 days; half to 7 days; none after | Approved 28 Nov (D14) |
| Group stay | Funeral weekend | 50% deposit; balance 2 days before arrival | One free date change; otherwise full refund to 14 days, half to 7, none after | Approved 28 Nov (D14) |
| Partner-run | Any product the partner insists runs on its own terms | The partner's terms | The partner's terms, shown on the item | From the site plan |

In every preset, if a partner cancels or weather stops an activity, the guest gets a full refund or a free date change. The partner agreement must back this.

A trip booked once its balance date has come (for example, a Standard trip booked 5 days before) is paid in full at booking (D57).

**Guest terms never beat the partner's.** Saving a product checks its policy against its partner's terms and refuses anything more generous. When a guest cancels, the partner is still owed what the agreement says (nothing at 14+ days, 50% of the net rate at 7 to 13 days, 100% under 7 days or for a no-show), and that amount goes on the payout list.

**Payments**

- Paystack in Ghana cedis, mobile money and card, in the name of 82Brands. Paystack charges [1.95% on local transactions](https://paystack.com/gh/pricing) and settles the next working day; transfers to mobile money cost GH₵1 each.
- The guest price already includes the Paystack fee; no card or mobile-money surcharge is shown.
- Guest money goes to a separate 82Brands account for client money. Partners are paid from it within 7 days of the service.
- Every payment and refund is confirmed by Paystack's server-to-server notice, never by the browser alone. A retried payment can never charge twice.

**Selling as a booking agent**

- Each item names its operator, their licence where one applies, and their terms. The footer, receipts and terms name 82Brands as the booking agent.
- Water and tour products never publish without the operator's licence and insurance on file. Josh never runs anything on the water.

**Personal data**

- Collect only what the booking needs: name, phone, optional email, party size, dates, special requests.
- Booking messages need one tick; offers need a separate, unticked box. Every message has a way to stop offers.
- A privacy notice explains use, retention and how to ask for a copy or deletion. Registration with the Data Protection Commission must be in place before go-live.
- Money OS and every report get totals only, never guest details. Partners receive only name, number of guests and a contact number, and the agreement requires them to delete it within 30 days.

**Quality requirements**

- First page within about 200 KB of code; images sized to the screen; no autoplay video; a low-data switch.
- Theme, product and guide pages render on the server and read without JavaScript.
- Installable PWA: the app shell, theme styles and catalogue are cached, refreshed daily. The itinerary lives on the phone until submitted.
- Each release is tested on a slow-3G profile and in airplane mode.
- Readable at arm's length on a small Android phone; tap targets at least 44 px; text contrast to WCAG AA.

## Out of scope

Everything below waits for a later phase so Phase 0 can ship by 28 February. The data model leaves room for each one.

| Not in Phase 0 | Comes in |
| --- | --- |
| Group trips: shared plans, rosters, split payment by mobile money or card, payment tracker and reminders, team budgets (D31, epic #98) | Phase 1, March to June 2027; groundwork in Phase 0 |
| AI chat concierge, in English: web first, then WhatsApp once Meta has verified 82Brands (#61, D237 to D239) | Phase 1, March to June 2027 |
| Gift vouchers, referral and affiliate codes | Phase 1 |
| Corporate accounts, invoicing, annual rate cards | Phase 1: built in #63 (D223, D224). Still later: credit terms (#583), emailing invoices (#584), company staff booking for themselves (#585) |
| Partners confirming by tapping WhatsApp buttons; price-list photo to catalogue | Phase 1 |
| Senchi's own flats, channel manager (Airbnb, Booking.com), founding-guest codes | Phase 2, about three months before opening |
| In-stay QR ordering, offline host app | Phase 2: built in #66 (D309 to D312), off until a flat's card is turned on. Still later: orders on a company's credit (#723), gift cards and moving or cancelling an order yourself (#724) |
| Automatic partner payouts by Paystack split, partner self-service page | Phase 3, after opening |
| Dynamic pricing, membership, other hosts on the platform | Phase 3 |
| MCP server for AI agents (D34, #120) | Phase 1 |
| Dollar prices, Twi and Ga, music per theme, native apps | Not planned yet |
| Displaying reviews on the site | Once there are 10 reviews; collecting them starts in Phase 0 |

## Success measures and launch criteria

Phase 0 counts as proven, around May 2027, when it hits the site plan's targets: five partners signed, 10 paid bookings, 10 reviews and one team day-out delivered.

**Measures, tracked monthly**

| Measure | Target | Source |
| --- | --- | --- |
| Paid bookings | 10 by proof date; then a monthly test of 8 lake day-outs, 4 partner weekends and 2 team day-outs | Site plan (a test target, not a forecast) |
| Margin kept | About GH₵15,000 to 20,000 a month at that test volume | Site plan illustration |
| Reviews | 10 by proof date, average 4.5 or better | Proposed |
| Visit to itinerary started | 15% of theme-page visits | Proposed baseline, to revise after a month |
| Itinerary to paid | 30% of submitted itineraries | Proposed |
| Payment success | 90% of started Paystack payments complete | Proposed |
| On-request answered in time | 95% within the partner's agreed hours | Proposed |
| Partner let-downs | None unresolved; every one refunded or replaced the same day | Site plan risk cover |
| Josh's admin time | Under 3 hours a week | Proposed |
| Running costs | Under US$100 a month, paid by 82Brands | Site plan estimate |
| Found by search and AI | Theme pages indexed; listed for 5 of the 15 priority questions by May | Proposed |

**Go-live checklist (all true by 28 February 2027)**

- [ ] Seven themes publish with tested bundles; three interest pages live
- [ ] Written rates and agreements on file for every published product; licences for water and tour products
- [ ] Paystack in live mode for 82Brands: a real mobile-money payment, a card payment and a refund completed
- [ ] Double-submit, dropped-connection and late-webhook tests pass with no duplicate booking or charge
- [ ] WhatsApp booking-message templates approved; email receipts sending
- [ ] Slow-3G and airplane-mode tests pass on a low-end Android phone
- [ ] Privacy notice, terms and booking-agent wording published; Data Protection Commission registration filed
- [ ] Google Business Profile, Search Console and analytics live
- [ ] Josh has run one complete booking of each mode (instant, on request, quote) end to end

## Open items

The build can start now. These items must land before the dates shown, and most belong to other departments.

| Item | Owner | Needed by |
| --- | --- | --- |
| Written net rates, terms and agreements for the five launch partners; each experience tested | Build and Operations | 15 January 2027 (catalogue loading) |
| GTA: which licence covers selling partner tours and transfers, and is the booking-agent model acceptable meanwhile | Build and Operations | Before go-live |
| Data Protection Commission registration | Build and Operations | Before go-live |
| Accountant: which company earns commissions (82Brands assumed), VAT and the 1% levy on resold partner products, client-money account | Senchi HQ | 31 January 2027 |
| Paystack business account and WhatsApp Business verification in 82Brands' name | Josh | 15 January 2027 |
| Five corporate targets for team day-outs | Growth | March 2027 |
| Photos and wording for each theme; Google Business Profile | Growth | 15 February 2027 |
| Monthly totals into Money OS `hub/experiences` | Finance and Model | From the first month-end after launch |
| Brand shortlist with domain checks | Site (this chat) | 13 December 2026 |

## Group trips (Phase 1, D31)

Goal: the app is the easiest way for a group to plan a trip together and pay their own shares.

| Part | What the guest gets | Issue |
| --- | --- | --- |
| Shared plan | The organiser invites people by link or WhatsApp. Everyone sees the plan and can suggest or vote on options; the organiser decides and submits | #99 |
| Roster and choices | Who is coming, and each person's add-ons (who joins the cruise, who wants the cake). Prices update on the server as people join or drop out | #100 |
| Split payment | Equal, by choices, or custom shares. Each person pays their own share by mobile money or card; the booking confirms when the required amount is in before the holds expire; the organiser can cover anyone missing; refunds go back to each payer | #101 |
| Payment tracker | Who has paid (amounts visible to the organiser by default), WhatsApp reminders before the deadline, a receipt per payer | #102 |
| Team budgets | A company sets a budget or per-person allowance; staff pay any extra themselves; the company gets one receipt | #103 |

Phase 0 groundwork: several payments per booking, each with its payer (#104); shareable plans (#96).

## Experience north star (D33)

Goal: the world's best place to plan and book an experience, starting with occasions at Senchi and the Volta, with rooms as part of the trip. We measure ourselves against Airbnb Experiences and aim to beat it where it is weakest: groups, occasions, local partners and mobile money.

| Principle | What the guest notices | Where it is built |
| --- | --- | --- |
| Talk, don't fill in forms | Say or type "a birthday for 8 on the 14th, about GH₵1,000 each" and watch the plan build itself; tap answers for everything else | Conversational planner (#111), concierge (#61) |
| The occasion sets the mood | Colours, type, photos, motion and wording change with the occasion, from a playful birthday to a quiet funeral weekend | Theme skins (#25), motion and media (#113) |
| No surprises on price | One total with fees included, shown before anything else; what's due now and when | Pricing engine (slice 2), v2 pages (#112) |
| Trust you can see | Each operator named with their licence; real reviews after launch; instant or on-request shown on every item | v2 pages (#112) |
| One place for the trip | Plan, booking, messages, directions, receipts and the group in one page from one link | Trip hub (#114) |
| Built for groups | Invite, vote, split the bill | Group trips (D31, #98) |
| Fast on any phone | Under 200 KB of JS on the first page; works on 3G and offline | Quality gates (#115), slow-3G checks (#52) |

Process: concept screens on a Claude Design canvas first (#110); Josh picks a direction; then code. Lighthouse and axe gates in CI keep performance and accessibility from slipping as the design gets richer.

## Agents and AI discovery (D34)

Goal: when someone asks an AI assistant for things to do near Accra or the Volta, the assistant finds us, understands our offers, and can book for them.

| Layer | What it does | When |
| --- | --- | --- |
| GEO | JSON-LD (Organization and TravelAgency, TouristTrip, Product or TouristAttraction with Offer, LocalBusiness, FAQPage), `llms.txt` and `llms-full.txt` from published records, AI crawlers allowed, answer-first pages | Phase 0 (#117, sitemap #27) |
| Open read API | `/api/v1/…` for themes, experiences, partners and availability, with an OpenAPI 3.1 spec linked from `llms.txt` | Built in slice 2 (#118, D55) |
| Agent booking | Quote, then a 15-minute hold, then a Paystack link that the human opens and pays, then status by booking code. Idempotent and attributed to the agent | Slice 3 (#119) |
| MCP server | Tools: search, get, availability, quote, hold and pay link, booking status; listed in the MCP registry | Phase 1 (#120) |
| Agent payments | ACP, AP2 and UCP once they reach Paystack or Ghana mobile money; until then, payment links | Watch, quarterly (#121) |
| Measurement | AI-referred visits, API and MCP calls by client, agent-attributed bookings | Slice 5 (#122) |

Rules that never bend for agents: the server computes every price; a human pays or approves every payment; consent is given by the human; agents see only their own booking; rate limits apply.

## The experience before the experience (D40)

**We sell experiences, so planning one should be an experience too, unmatched anywhere.** From the first question to the plan the group pays for, the site should feel like the trip has already started: playful, warm, easy and shared. Every screen is judged by this. A step that feels like filling in a form fails, however correct it is.

The planner (#111) delivers it with three screens that work as one:

1. **Keep or skip.** Build your own from a deck of stop cards: tap the heart or swipe right to keep, the cross or swipe left to skip, "Tell me more" to turn the card over. Friends keep and skip on the same deck, and what everyone keeps goes into the plan (D31). A plain list of the same stops, by kind, is always one tap away for scanning, keyboards and screen readers.
2. **The day against the sky.** A boarding pass holds the occasion, date and group. The day runs down a sky from dawn to dusk, with each stop at its hour, the drives between them and free time as an open gap. Kept stops land at sensible times, or the guest starts from an occasion's ready-made plan.
3. **Shape it.** Hold and drag a stop to move it: it snaps to the partner's times and warns of clashes, with Earlier and Later buttons as the alternative. Tap a stop to swap it or remove it, tap a gap to add from your ideas, or tell me ("move lunch after the cruise").

**Rules:**
- The total updates with every change, from the quote engine (D39).
- Unpublished prices say "to confirm"; nothing is invented.
- The plan saves on the phone and works offline.
- Motion is gentle and turns off with reduced motion.

Concept boards: C-Swipe, C-Sky and C-Curate on the v2 canvas (https://claude.ai/artifact/5oo6ptpayghAjjMLQGUJJv).

## Guest design direction (D36)

Josh chose Direction C, "Talk first, made warm", from the v2 concept canvas (#110, https://claude.ai/artifact/5oo6ptpayghAjjMLQGUJJv):

- **Home** asks "Escaping or celebrating?" with two tappable postcards and a press-and-talk orb.
- **Ask:** the screen turns to the occasion as soon as the guest answers. What they say fills the plan as chips they can change.
- **Plan:** a stack of tickets with group votes and each person's share.
- **Invite:** what a friend opens, with their share to pay.

The look follows Airbnb's principles (white space, photos first, one action per screen, a tab bar on phones) with our own warm palette: ember, sun, lagoon and hibiscus. The guide speaks as "I", like a travel buddy.

Guests see the platform brand; a host's own brand on its storefront pages is a paid add-on, off by default (D38, #142). The interim design system is at https://claude.ai/artifact/Lmcg6tGJW6YrP8Zv8zjBt5. It has three modes (guest, back office, partner) and the override rules for hosts and occasions. Code adopts it in #139. The brand name and logo replace the placeholders later without renaming any token.

## Differentiators (D37, epic #127)

Goal: features Airbnb Experiences doesn't offer in our markets, built in order of how much they help a guest book and come back. Sizes are build-time estimates (S up to a week, M two to three weeks, L four to six). Any outside cost (content shoots, a 360 camera, speech API fees) is quoted before its phase and paid from 82Brands profit.

| Differentiator | What the guest gets | Phase | Size | Issue |
| --- | --- | --- | --- | --- |
| Trust layer | Each ticket shows the partner's licences and safety checks, and when we last tested the experience | Phase 1 | S–M | #136 |
| Voice in Ghanaian languages | Talk to the buddy in Twi, Ga, Ewe or Fante as well as English and French; every answer shown back to correct | Later: shelved for Phase 1 (D236) | M | #130 |
| Near you, anywhere | Discovery by travel time from where you are, and a plan-from-abroad mode for the diaspora and visitors | Phase 1 | M | #131 |
| Surprise mode | Plan a birthday, proposal or anniversary the guest of honour can't see, with a teaser invite and a reveal on the day | Phase 1 | S–M | #134 |
| Weather-aware plans | I suggest moving outdoor stops before rain or wind, one tap under the change terms | Phase 1 | S–M | #135 |
| Trip companion | On the day: live timeline, pick-up and boarding status, arrival check-in, share-my-trip with family | Phase 1 | M, then L | #132 |
| Memories | A shared album for the group, then a short story to share and a reminder a year later. Private to the people on the trip, kept 13 months (by default), a public link only as a one-way door (D208 to D211, `docs/code/49-memories.md`) | Phase 1 (album), Phase 2 (story) | M + M | #133 |
| AR treasure trail | Hidden stories and viewpoints overlaid on a hike or boat trip, collected as you go | Phase 2: built 24 Dec 2026, waiting for the Akwamu Gorge site visit (D306) | L | #128 |
| Share the AR moment | Record the AR view as a short clip and send it to friends | Phase 2: built 24 Dec 2026 (D307) | M | #129 |
| Go hunts | A treasure hunt on foot for one group's teams: a card's word is a find, with a Hunt view and a Leaderboard | Slice 1 built 26 Dec 2026: 82Brands opens each one, for invited groups at Senchi Retreat first (D383, D386, `docs/code/67-go-hunts.md`). Next: rounds, then open to join with a price. Hunts by the ticket with a least number, and sponsors, are built in the back office, off (D517, D518, #1114): guests can't buy or see a sponsor before their screens have a yes and #890 lets ticket holders join a team | M | #890, #1114 |
| People around | Guests on a trip nearby who choose to can see what others are up for and join an open table; never a list of people | Slices 1 and 2 built 26 Dec 2026, off (D384, D387, D388, D409, D410, `docs/code/68-people-around.md`): tables, and a chat after a yes with block and report. It can't go live before the lawyer's word | M | #891 |
| Tour organisers | People who bring their own group: approved like a business, a public page, and trips anyone with the link can join; each traveller pays their own share | Slice 1 built 27 Dec 2026, off (D415 to D418, `docs/code/70-organisers.md`). It can't go live before the lawyer has read the agreement. The share and their earnings page: #992 | M | #892 |
| VR previews | Look around a venue or route in 360 degrees on a phone or headset before booking | Phase 2: built 24 Dec 2026, waiting for real 360 photos (D308) | S–M | #137 |
| Guides and creators | Local guides publish their own experiences and AR treasures and get paid | Phase 3 | L | #138 |

Already planned elsewhere and part of the same story: the conversational planner and voice (#111), group trips and split payment (#98), agent booking (#116), vouchers and gifting (Phase 1).

**AR and VR on today's phones (checked 30 November 2026).**
- **WebXR AR runs in Chrome on Android** (not used in the first version, D306). It does not run in Safari on iPhone, or in any iPhone browser, since they all use Safari's engine.
- **The first AR trail needs no WebXR.** It places markers with the camera, GPS and compass, which works on both. Precise anchoring on iPhone needs a native app shell with ARKit; that's a decision for when the pilot proves the idea.
- **We build on open web APIs.** 8th Wall, the usual hosted WebAR platform, closed its hosted service in February 2026 and is now open source.
- **VR is ready in headsets.** WebXR VR works in the Meta Quest browser and on Apple Vision Pro, so VR previews can open full screen there.

**Rules for all of them.**
- Location, camera and voice are asked for only when the guest taps the feature, and are never required to book.
- Voice and location are personal data and fall under the Data Protection Commission registration.
- Nothing here may push the first page past the 200 KB JavaScript budget: AR, VR and the story maker load only when opened.
- No AR is used near water edges or on a boat deck.

## Saved: the guest's wishlist (#229, approved in D51)

Goal: a guest can keep anything they like with one tap, come back to it later, and share it with the people they're planning with, without signing in.

**What the guest gets**

| Part | What the guest gets |
| --- | --- |
| A heart on everything bookable | Every stay card, Near you card, occasion card and planner option, and the top of every experience and stay page, has a heart. One tap fills it with a short pop and shows "Saved. See your saved list" with **Undo**. Tapping a filled heart takes it off. No sign-in, no pop-up, no form. |
| The Saved page | `/saved`, from a heart with a count in the header on laptops and in the menu on phones. Stays, things to do and occasions in their own rows, as the same cards as elsewhere, with today's prices from the server. Something no longer published says "No longer available" with **Remove**. Empty: "Tap the heart on anything you like and I'll keep it here." |
| Plan from what you saved | **Plan a trip with these** opens the planner on A stay at Senchi with the saved stay and things to do (the same address the stay page uses, D49). With no stay saved, it opens the planner for a day trip. |
| Share on WhatsApp | **Share** sends a link that opens a read-only copy of the list (`/saved?items=…`, product and occasion slugs only). Whoever opens it can tap hearts to keep any of them in their own list. Groups then plan together in the shared plan (#99). |
| Keep it across phones | Phase 0 keeps the list on the phone. Once guests can sign in (slice 3), signing in moves it to their account and merges it with anything saved on another phone. |

**Rules**
- The lists live on the phone (localStorage; for this visit only in private modes): names, slugs and when each was saved, at most 20 lists of 100. No prices (they always come fresh), no contact details, nothing on the server until the guest signs in, except the anonymous daily count per product.
- The Saved page says that clearing the browser's data clears the list, until the guest signs in.
- The heart is a real button: it says "Save F2, a flat for two" or "Remove F2, a flat for two from saved", shows its state to screen readers (`aria-pressed`), is at least 44 px, and works without hover.
- Agents (D34) never see a guest's list; the shared link carries slugs only.
- No new JavaScript on the first page beyond the heart itself; the Saved page loads when opened.

**Measures:** the share of visits that save something, and how many saved items end up in a booking.

**Size:** S–M, about a week, no outside cost. Depends on nothing new; account sync waits for guest sign-in (slice 3).

**Josh's choices (D51):** named lists from the start, a heart, and anonymous save counts now. In practice: the first heart makes "My saves" and later hearts go to the list used last; **Change list** in the toast after a save moves or copies it into any list or a new one. Hosts see **Saves (30 days)** in the catalogue; partners see theirs when the partner back office comes.

## Test Lab: paid remote testers (D64)

A small paid team of remote testers runs the Senchi test plans on their own phones and networks, before launch (a full round per release) and after (a regression round per release and spot checks). Built in #279 to #282; the technical design is in the TRD.

| Who | What they can do |
| --- | --- |
| Tester | See their round and assigned sections; report each test on the phone (result, notes, device, network and speed, town, build, screenshots or a recording link, minutes); see their verified hours and pay |
| Sys-admin (Site chat or Josh) | Invite testers; load a plan's tests; create a round from a release and assign sections; review each report; turn an accepted failure into a GitHub issue; see the coverage grid against the device and network matrix; take the monthly payout list |

**Rules:** testers never see real guest data or pay with real money; a report counts towards pay only when accepted; every pull request names its plan's new and changed sections so rounds can be assigned.

**Measures:** every section covered on each target cell before a release goes live; accepted failures per round; days from report to issue.

**Cost:** rates and caps from Finance, about GH₵22,000 from February 2027 to three months after opening, from 82Brands profit (estimates).
