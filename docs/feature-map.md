# Feature map

Everything a person can do in the app, from their side: where it lives, the manual page that explains it, the check that proves it works, and the test-plan sections that try it by hand (#331, D90). Agents, testers and issues name features by these IDs (G3, S7…), so everyone means the same thing.

**Rules.** A pull request that adds or changes something a person can do updates its row in the same pull request. IDs are never reused; a removed feature's row is deleted and its ID retired. `tests/unit/docs/feature-map.test.ts` fails when a page under `app/pages` or `layers/*/app/pages`, or a route under `/api/v1`, has no row; when a row names a route, manual page, script, unit test or smoke step that doesn't exist; and when a row without an automated check is missing from Gaps.

**Columns.**
- **Route:** the page's path as its file names it (`[slug]` for a part that changes); `GET /api/v1/…` for public API routes; `POST /mcp` for the MCP server.
- **Manual:** the page in `docs/manual/` (and section) a person reads; `—` when there is none yet.
- **Check:** what runs on every ready pull request. `smoke: <words>` is the smoke-test step whose `echo "== …"` line starts with those words (`.github/workflows/smoke.yml`); `scripts/…` runs inside the smoke test; `tests/unit/…` runs in CI's unit tests. `loads` means the smoke test only proves the page renders (the "every back-office page renders" step): its behaviour is unchecked, so the row is in Gaps. `—` means nothing checks it.
- **Plan:** sections of the master test plan in `docs/test-plans/` (D156), by short name: **Planner** ([the planner](test-plans/planner.md)), **Two-step** ([two-step sign-in](test-plans/two-step-sign-in.md)), **Test Lab** ([Test Lab](test-plans/test-lab.md)), **Booking** ([booking and payment](test-plans/booking-payment.md)), **Guest booking** ([guest booking](test-plans/guest-booking.md)), **Motion** ([motion and media](test-plans/motion-media.md)), **Search** ([search and structured data](test-plans/search-structured-data.md)), **Back office** ([back office](test-plans/back-office.md)), **Payouts** ([payouts](test-plans/payouts.md)), **Reports** ([reports and guest data](test-plans/reports-guest-data.md)), **Theme editing** ([theme editing](test-plans/theme-editing.md)), **AI agents** ([AI agents](test-plans/ai-agents.md)), **Reminders** ([reminders and offline](test-plans/reminders-offline.md)), **Partners** ([partner logins](test-plans/partner-logins.md)).

## Guests (G): the public site, no account

| ID | What they can do | Route | Manual | Check | Plan |
| --- | --- | --- | --- | --- | --- |
| G1 | Pick an occasion on the home page, by tab or by mood; Make it yours; the Experiences and Stays doors | `/` | [08 What guests see](manual/08-guest-site.md#what-guests-see) | smoke: guest pages are public and server-rendered<br>smoke: make it yours ends every row<br>smoke: the two doors<br>scripts/axe-check.mjs | Planner A, O, AI |
| G2 | Read an occasion's page: the day as tickets, what's included, Tell me; its hero photo and See it move | `/[theme]` | [08 What guests see](manual/08-guest-site.md#what-guests-see)<br>[08 Motion, photos and Data and motion](manual/08-guest-site.md#motion-photos-and-data-and-motion) | smoke: occasion pages v2<br>smoke: the 404 page is ours<br>tests/unit/themes/occasions.test.ts<br>tests/unit/themes/theme-media.test.ts<br>scripts/flow-check.mjs | Planner K<br>Motion B, C |
| G3 | Plan a day: keep or skip, the day against the sky, shape it by tapping and dragging | `/plan/[theme]` | [08 What guests see](manual/08-guest-site.md#what-guests-see) | smoke: the planner: public, signed out<br>smoke: a shaped day<br>smoke: day by day<br>tests/unit/catalogue/quote.test.ts<br>scripts/flow-check.mjs | Planner B, C, J, Q, V |
| G4 | Plan by talking: the chat start, the talk box and the mic | `/plan/[theme]` | — | smoke: the chat start is server-rendered<br>tests/unit/catalogue/plan-chat.test.ts | Planner D, S, AK |
| G5 | Keep or skip ideas for an occasion | `/plan/[theme]/ideas` | — | smoke: keep or skip<br>tests/unit/catalogue/deck.test.ts | Planner AC |
| G6 | Build their own day from a mood, or from Tell me | `/plan` | — | smoke: build your own<br>tests/unit/catalogue/own-day.test.ts | Planner AH, AJ |
| G7 | See what's paid when, the terms and the price in pounds, dollars or euros | `/plan/[theme]` | [11 Payment terms](manual/11-payment-terms.md) | smoke: the quote names its policy<br>smoke: the quote carries the terms<br>smoke: approximate pounds, dollars and euros<br>tests/unit/catalogue/quote-examples.test.ts | Planner AE, N |
| G8 | Find a stay that fits the group and its nights | `/plan/[theme]` | — | smoke: stays that fit<br>smoke: a stay too small for the group<br>smoke: minimum nights by arrival day<br>tests/unit/catalogue/stay-suggest.test.ts | Planner R, T, P |
| G9 | Read an experience's page: photos, who runs it, booking box, its questions | `/experiences/[slug]` | [08 Products and partners](manual/08-guest-site.md#products-and-partners)<br>[08 Search engines and AI assistants](manual/08-guest-site.md#search-engines-and-ai-assistants) | smoke: draft products and placeholder partners stay hidden<br>scripts/axe-check.mjs<br>scripts/flow-check.mjs<br>tests/unit/catalogue/trust.test.ts<br>tests/unit/catalogue/product-faqs.test.ts<br>tests/unit/catalogue/geo.test.ts | Planner L, M; Search A, B |
| G10 | Read a stay's page and pick nights, its questions | `/stays/[slug]` | — | smoke: a stay's own page with its photos<br>smoke: a stay's page says the fewest nights<br>scripts/flow-check.mjs<br>scripts/llms-check.mjs<br>tests/unit/catalogue/product-faqs.test.ts | Planner W<br>Search A, B |
| G11 | Read a partner's page | `/partners/[slug]` | [08 Products and partners](manual/08-guest-site.md#products-and-partners) | smoke: draft products and placeholder partners stay hidden | Planner M |
| G12 | Save things with hearts, in named lists, and share a list | `/saved` | — | smoke: a heart counts on the product<br>tests/unit/catalogue/savedLists.test.ts | Planner Y |
| G13 | Take a plan with them: share, add to calendar, directions | `/plan/[theme]` | — | smoke: take a plan with you<br>tests/unit/catalogue/trip-share.test.ts | Planner AD, AG |
| G14 | Keep planning with no signal | `/plan/[theme]` | [10 Offline and weak signal](manual/10-guest-app.md#offline-and-weak-signal) | scripts/offline-check.mjs | Planner E, AF |
| G15 | Install the guest app and get updates | `/` | [10 Installing](manual/10-guest-app.md#installing) | smoke: the installable app<br>tests/unit/pwa-options.test.ts | Planner X |
| G16 | Ask a person on WhatsApp from any guest page | `/[theme]` | — | smoke: Ask a person on WhatsApp<br>tests/unit/themes/contact-whatsapp.test.ts | Planner K |
| G17 | Leave their email for an occasion that isn't open yet | `/[theme]` | [08 Sign-ups](manual/08-guest-site.md#sign-ups) | smoke: interest sign-up | — |
| G18 | Book a day: contact details and terms, a 15-minute hold, pay the deposit on Paystack, with an offer code | `/plan/[theme]` | [11 Payment terms](manual/11-payment-terms.md), [20 Offer codes](manual/20-offer-codes.md) | scripts/booking-check.mjs<br>scripts/payment-check.mjs<br>tests/unit/booking/guest-booking.test.ts<br>tests/unit/booking/holds.test.ts<br>scripts/flow-check.mjs<br>tests/unit/booking/came-from.test.ts | Guest booking A, B, C, D, E; Booking O |
| G19 | Open their booking from its signed link and pay what's due; agree to the terms first on a booking an assistant made | `/booking/[code]` | [08 What guests see](manual/08-guest-site.md#what-guests-see) | smoke: the guest's booking page<br>scripts/payment-check.mjs<br>scripts/flow-check.mjs<br>tests/unit/booking/payments.test.ts | Guest booking B, K; Booking C, O |
| G30 | Plan a trip together: share the plan from the planner (Plan it together), read it by link, join with a first name and phone (an SMS code while the switch is on), vote with this-or-that cards or on the day, comment, suggest; organisers ask, settle, add suggestions, make organisers, and change or book it in the planner | `/g/[code]` | [08 Planning together](manual/08-guest-site.md#planning-together) | scripts/group-check.mjs<br>tests/unit/groups/group-plan.test.ts<br>scripts/axe-check.mjs | Groups A, B, C, D, E |
| G20 | Share a trip card with their group | `/t/[token]` | — | smoke: the trip card<br>tests/unit/booking/trip-card.test.ts | Guest booking F |
| G21 | Read the privacy notice | `/privacy` | — | smoke: guest pages are public and server-rendered<br>scripts/axe-check.mjs | — |
| G23 | Read the booking terms (a draft until the lawyer's text, #107) | `/terms` | — | scripts/axe-check.mjs | — |
| G24 | Choose Data and motion for their phone (Light on data, Less motion, Buzz); see each occasion move its own way, a postcard grow into its page, and the booking confirmed once | `/` | [08 Motion, photos and Data and motion](manual/08-guest-site.md#motion-photos-and-data-and-motion) | scripts/flow-check.mjs<br>tests/unit/themes/motion.test.ts<br>tests/unit/themes/theme-media.test.ts | Motion A, B, D, E, F |
| G22 | Agents and partner sites read occasions, experiences, partners, availability and the API description | `GET /api/v1/themes`<br>`GET /api/v1/themes/[slug]`<br>`GET /api/v1/experiences`<br>`GET /api/v1/experiences/[slug]`<br>`GET /api/v1/partners`<br>`GET /api/v1/partners/[slug]`<br>`GET /api/v1/availability`<br>`GET /api/v1/openapi.json` | — | smoke: public API v1<br>tests/unit/catalogue/api-v1.test.ts | Planner AA |
| G25 | Agents book for a person: price a day, book it with a 15-minute hold, hand the person the payment link, read the status | `POST /api/v1/quotes`<br>`POST /api/v1/bookings`<br>`GET /api/v1/bookings/[code]` | — | scripts/agent-check.mjs<br>tests/unit/catalogue/api-v1.test.ts | Booking K |
| G26 | Assistants use Senchi as tools over MCP: occasions, search, an experience, availability, a quote, a 15-minute hold with the person's payment link, the booking's status | `POST /mcp` | — | scripts/mcp-check.mjs<br>tests/unit/booking/mcp.test.ts | AI agents A, B |
| G28 | Turn on reminders on this phone for their booking (two days before the trip, before the balance), and turn them off | `/booking/[code]` | [10 Reminders on the phone](manual/10-guest-app.md#reminders-on-the-phone) | smoke: reminders on this phone<br>tests/unit/platform/push.test.ts<br>tests/unit/booking/push-reminder.test.ts | Reminders A, B, C |
| G29 | Join an occasion's list or save something with no signal: kept on the phone and sent when the signal returns | `/[theme]` | [10 Offline and weak signal](manual/10-guest-app.md#offline-and-weak-signal) | tests/unit/pwa-options.test.ts | Reminders D |

## Anyone with an account (A)

| ID | What they can do | Route | Manual | Check | Plan |
| --- | --- | --- | --- | --- | --- |
| A1 | Sign in with email and password | `/signin` | [01 Signing in](manual/01-signing-in.md#signing-in) | smoke: admin sign-in<br>smoke: session check, signed in | Two-step B |
| A2 | Finish signing in with an authenticator code or a backup code | `/signin/two-factor` | [01 Two-step sign-in](manual/01-signing-in.md#two-step-sign-in-an-authenticator-app) | scripts/two-factor-check.mjs | Two-step B, C |
| A3 | Turn on two-step sign-in, get new backup codes, change their password | `/admin/[tenant_slug]/settings/security` | [01 Two-step sign-in](manual/01-signing-in.md#two-step-sign-in-an-authenticator-app) | scripts/two-factor-check.mjs | Two-step A, E |
| A4 | Reset a forgotten password by email | `/forgot-password`<br>`/reset-password` | [01 Forgotten password](manual/01-signing-in.md#forgotten-password) | smoke: account: forgotten password, profile, sign out, the 403 page | Two-step F; Test Lab B |
| A5 | Accept an invitation and make their account | `/accept-invitation/[id]`<br>`/signup/invited` | [01 Getting an account](manual/01-signing-in.md#getting-an-account) | scripts/api-cross-tenant.mjs | — |
| A6 | Try to sign up uninvited and be refused (self sign-up off) | `/signup` | [01 Getting an account](manual/01-signing-in.md#getting-an-account) | smoke: sign-up is by invitation only | — |
| A7 | Land in the back office: their first organisation, or /lab for a tester | `/admin`<br>`/admin/[tenant_slug]` | [00 What each person sees](manual/00-roles-and-access.md#what-each-person-sees) | smoke: admin has an organisation and lands on its dashboard<br>scripts/test-lab-check.mjs | Test Lab B |
| A8 | Switch organisation, with menus following the one on screen | `/admin/[tenant_slug]` | [01 Switching organisations](manual/01-signing-in.md#switching-organisations) | smoke: organisation profile and System | — |
| A9 | Change their name and password; see their email; no photo upload and no self-service delete (D175) | `/admin/[tenant_slug]/settings` | [01 Your profile](manual/01-signing-in.md#your-profile) | smoke: account: forgotten password, profile, sign out, the 403 page<br>tests/unit/platform/one-way-doors.test.ts | — |
| A10 | Sign out | `/logout` | — | smoke: account: forgotten password, profile, sign out, the 403 page | — |
| A11 | See that a page isn't theirs to open | `/403` | — | smoke: account: forgotten password, profile, sign out, the 403 page<br>smoke: a plain user gets 404 on System pages and 403 on admin data | — |
| A12 | Read Help for what they do: open a page's section with ?, browse and search the manual (#332) | `/admin/[tenant_slug]/help/[[slug]]`<br>`/lab/help/[[slug]]` | [16 Using Help](manual/16-help.md) | smoke: the manual: signed out<br>scripts/test-lab-check.mjs<br>tests/unit/manual/manual.test.ts | — |
| A13 | Read What's new: the release notes for them, with what's on the test site now, and for testers what to test again (#333) | `/admin/[tenant_slug]/whats-new`<br>`/lab/whats-new` | [16 What's new](manual/16-help.md#whats-new) | smoke: What's new: signed out<br>scripts/test-lab-check.mjs<br>tests/unit/manual/releases.test.ts | — |
| A14 | See who they're signed in as and this session; link Google when Google sign-in is on | `/admin/[tenant_slug]/profile` | [01 Your profile](manual/01-signing-in.md#your-profile) | loads | — |
| A15 | Send feedback: a tester goes to the Test Lab, anyone else emails 82Brands with the page in the subject; Documentation opens Help (#371) | `/admin/[tenant_slug]` | [16 Feedback](manual/16-help.md#feedback) | tests/unit/platform/starter-links.test.ts | — |

## Hosts (H): owners, admins and members of a host organisation

| ID | What they can do | Route | Manual | Check | Plan |
| --- | --- | --- | --- | --- | --- |
| H1 | Add products, set prices, photos and schedules, and publish; told which bookable occasions lose a priced stop when one is unpublished | `/admin/[tenant_slug]/catalogue`<br>`/admin/[tenant_slug]/catalogue/products/[id]` | [09 Products](manual/09-catalogue.md#products) | smoke: catalogue admin<br>smoke: a bookable theme's bundle item off sale<br>smoke: product photos by link<br>smoke: one schedule rule per weekday<br>smoke: slots<br>scripts/api-cross-tenant.mjs<br>tests/unit/catalogue/pricing.test.ts | Planner L<br>Theme editing H |
| H2 | Enter a product's own cancellation terms | `/admin/[tenant_slug]/catalogue/products/[id]` | [09 Products](manual/09-catalogue.md#products) | smoke: the quote carries the terms<br>tests/unit/catalogue/cancellation.test.ts | Guest booking G |
| H3 | Add partners and keep their records | `/admin/[tenant_slug]/catalogue/partners/[id]` | [09 Partners](manual/09-catalogue.md#partners) | scripts/api-cross-tenant.mjs<br>smoke: a partner's record saved from its page | — |
| H4 | See 30 days of saves on their products | `/admin/[tenant_slug]/catalogue` | — | smoke: a heart counts on the product | Planner Y |
| H5 | Invite members, change their roles, remove them | `/admin/[tenant_slug]/settings/members` | [00 People and roles](manual/00-roles-and-access.md#people-and-roles) | scripts/api-cross-tenant.mjs<br>tests/unit/organization.test.ts | — |
| H6 | Change the organisation's name, logo and details | `/admin/[tenant_slug]/settings/organization`<br>`/admin/[tenant_slug]/settings/organizations` | [02 Organisation settings](manual/02-organisations.md#organisation-settings) | scripts/api-cross-tenant.mjs | — |
| H7 | Read what each role may do | `/admin/[tenant_slug]/settings/roles` | [00 People and roles](manual/00-roles-and-access.md#people-and-roles) | tests/unit/org/roles-matrix.test.ts | — |
| H8 | See on Home what needs doing: partners to answer, quote requests, quotes out, balances due, guests at checkout, today's and tomorrow's trips; overdue in red, and emailed once when it turns red | `/admin/[tenant_slug]` | [17 Home: what needs doing](manual/17-bookings.md#home-what-needs-doing) | scripts/back-office-check.mjs<br>scripts/api-cross-tenant.mjs<br>tests/unit/booking/staff.test.ts<br>tests/unit/booking/late-alerts.test.ts<br>scripts/late-alert-check.mjs | Back office A |
| H9 | Find a booking by code, name, phone or email; filter by status and upcoming or past, and by AI assistants that made or sent it (from Home's card) | `/admin/[tenant_slug]/bookings` | [17 Finding a booking](manual/17-bookings.md#finding-a-booking) | scripts/back-office-check.mjs<br>scripts/api-cross-tenant.mjs<br>tests/unit/catalogue/ai-traffic.test.ts | Back office B, L |
| H10 | Open a booking: stops, the guest's contact, money, history; WhatsApp the guest or copy their link | `/admin/[tenant_slug]/bookings/[code]` | [17 One booking](manual/17-bookings.md#one-booking) | scripts/back-office-check.mjs<br>scripts/api-cross-tenant.mjs<br>tests/unit/booking/staff.test.ts | Back office C |
| H11 | Quote a group or team day out: price each stop, add or take off stops, set the pay-by date, add a note, send it | `/admin/[tenant_slug]/bookings/[code]` | [17 Quotes](manual/17-bookings.md#quotes) | scripts/quote-check.mjs<br>scripts/back-office-check.mjs | Back office D, H |
| H12 | Record a partner's yes or no; cancel a booking with the refund its terms allow | `/admin/[tenant_slug]/bookings/[code]` | [17 Partner answers](manual/17-bookings.md#partner-answers)<br>[17 Cancelling](manual/17-bookings.md#cancelling) | scripts/partner-check.mjs<br>scripts/cancel-check.mjs<br>tests/unit/booking/cancel.test.ts | Back office E, F |
| H13 | See Home's figures for chosen dates: bookings, guests, money collected and money that needs attention, a chart of what came in, and the latest bookings | `/admin/[tenant_slug]` | [17 Home's figures](manual/17-bookings.md#homes-figures) | scripts/back-office-check.mjs<br>scripts/api-cross-tenant.mjs<br>tests/unit/booking/staff.test.ts | Back office G |
| H14 | See what each partner is owed: stops delivered and late cancellations, built every Monday or now; mark a payout paid with its mobile-money reference | `/admin/[tenant_slug]/payouts` | [18 What is owed](manual/18-payouts.md#what-is-owed-and-when)<br>[18 Paying by mobile money](manual/18-payouts.md#paying-by-mobile-money) | smoke: the payout list<br>scripts/api-cross-tenant.mjs<br>tests/unit/booking/payouts.test.ts | Payouts A, B, E |
| H15 | Pay a partner now by Paystack transfer and approve it with Paystack's code; register their mobile money (sys-admins) | `/admin/[tenant_slug]/payouts` | [18 Pay now](manual/18-payouts.md#pay-now-by-paystack-transfer-82brands) | smoke: the payout list<br>tests/unit/payments/payouts.test.ts | Payouts C |
| H16 | Download a partner's monthly statement as PDF or CSV | `/admin/[tenant_slug]/payouts` | [18 Monthly statement](manual/18-payouts.md#monthly-statement) | smoke: the payout list<br>tests/unit/booking/payouts.test.ts | Payouts D |
| H17 | Read monthly totals by occasion (bookings, guests, takings, refunds, fees, partners owed and paid, kept) and download them as CSV for Money OS | `/admin/[tenant_slug]/reports` | [19 Monthly totals](manual/19-reports-and-guest-data.md#monthly-totals) | smoke: a guest's data and the monthly totals<br>scripts/api-cross-tenant.mjs<br>tests/unit/booking/totals.test.ts | Reports A |
| H18 | See the host's guests from its bookings: name, phone, email, bookings, totals, next and last trip; open their bookings | `/admin/[tenant_slug]/guests` | [21 Guests](manual/21-guests.md) | tests/unit/customers/guests.test.ts<br>smoke: Guests from bookings<br>scripts/api-cross-tenant.mjs | Booking Q |
| H20 | Move a request, quote or booked day to another day: the server's price and places for the new day, money paid kept, the reason in the history | `/admin/[tenant_slug]/bookings/[code]` | [17 Changing the date](manual/17-bookings.md#changing-the-date) | scripts/move-check.mjs<br>scripts/api-cross-tenant.mjs<br>tests/unit/booking/move.test.ts | Back office I |
| H21 | Send the guest their quote or their booking again, by email or SMS, through the outbox | `/admin/[tenant_slug]/bookings/[code]` | [17 Sending again](manual/17-bookings.md#sending-the-quote-or-the-booking-again) | scripts/message-check.mjs<br>scripts/api-cross-tenant.mjs<br>tests/unit/booking/booking-message.test.ts | Back office J |
| H22 | Add a staff note on a booking: in the history with who wrote it, never the guest's, no card or ID numbers | `/admin/[tenant_slug]/bookings/[code]` | [17 Notes](manual/17-bookings.md#notes) | scripts/back-office-check.mjs<br>scripts/api-cross-tenant.mjs<br>scripts/rls-cross-tenant.mjs<br>tests/unit/booking/notes.test.ts | Back office K |
| H19 | See on Home what AI assistants brought in the chosen dates: bookings they made and bookings their links sent, booked and their value, by assistant; open them in Bookings | `/admin/[tenant_slug]` | [17 Home's figures](manual/17-bookings.md#homes-figures) | smoke: Home's AI assistants card<br>scripts/api-cross-tenant.mjs<br>tests/unit/catalogue/ai-traffic.test.ts | Booking S |

## Partners (P): members of a partner organisation

| ID | What they can do | Route | Manual | Check | Plan |
| --- | --- | --- | --- | --- | --- |
| P1 | Ask to become a host | `/admin/[tenant_slug]/settings/organization` | [02 Becoming a host](manual/02-organisations.md#becoming-a-host-partner--full-tenant) | scripts/api-cross-tenant.mjs | — |
| P2 | Answer their own asked stops once the guest has paid: yes in one tap, no with a reason and a confirm; be told by SMS and email once; see the next 7 days and what they're owed | `/admin/[tenant_slug]`<br>`/admin/[tenant_slug]/partner` | [23 Answering a booking](manual/23-partners.md#answering-a-booking) | smoke: partner logins<br>scripts/api-cross-tenant.mjs<br>tests/unit/booking/partner-portal.test.ts | Partners A, B, C, D |
| P3 | See their stops by day, coming up or past, and where each stands | `/admin/[tenant_slug]/partner/trips` | [23 Your trips](manual/23-partners.md#your-trips) | smoke: partner logins<br>scripts/api-cross-tenant.mjs | Partners E |
| P4 | See what they're owed and their payouts, and download a statement per host per month | `/admin/[tenant_slug]/partner/money` | [23 Your money](manual/23-partners.md#your-money) | smoke: partner logins<br>scripts/api-cross-tenant.mjs | Partners F |

## Testers (T): paid remote testers (D64)

| ID | What they can do | Route | Manual | Check | Plan |
| --- | --- | --- | --- | --- | --- |
| T1 | Turn on two-step sign-in before the Test Lab opens | `/lab` | [13 Before your first round](manual/13-lab-rounds.md#before-your-first-round) | scripts/test-lab-check.mjs | Test Lab B |
| T2 | List their phones and browsers, and their mobile money details | `/lab` | [13 Before your first round](manual/13-lab-rounds.md#before-your-first-round) | scripts/test-lab-check.mjs<br>tests/unit/testlab/lab-rules.test.ts | Test Lab C |
| T3 | See their rounds, sections and tests, with the plan's test data and the section's notes | `/lab` | [13 Your rounds](manual/13-lab-rounds.md#your-rounds) | scripts/test-lab-check.mjs | Test Lab G, J |
| T4 | Read a test's steps and expected result, and report it with device, network, speed, steps and screenshots | `/lab/report/[assignmentId]/[caseId]` | [14 Sending a report](manual/14-lab-reporting.md#sending-a-report) | scripts/test-lab-check.mjs | Test Lab G, J |
| T5 | See their pay for a month and why each report was accepted or rejected | `/lab` | [15 Reading My pay](manual/15-lab-pay.md#reading-my-pay) | scripts/test-lab-check.mjs | Test Lab I |

## Sys-admins (S): 82Brands staff with the platform role

| ID | What they can do | Route | Manual | Check | Plan |
| --- | --- | --- | --- | --- | --- |
| S1 | Read the audit log | `/admin/[tenant_slug]/system`<br>`/admin/[tenant_slug]/settings/audit-log` | [06 Audit log](manual/06-audit-log.md) | smoke: a plain user gets 404 on System pages<br>smoke: System pages' data | — |
| S2 | Add hosts and partners; decide requests to become a host | `/admin/[tenant_slug]/system/organizations` | [02 Adding a host or partner](manual/02-organisations.md#adding-a-host-or-partner-82brands) | smoke: organisation profile and System | — |
| S3 | List, create and ban users, and set their platform role | `/admin/[tenant_slug]/system/users` | — | smoke: sys-admin can use the admin API<br>smoke: System pages' data | — |
| S4 | See who is a sys-admin and what each organisation role may do | `/admin/[tenant_slug]/system/access-control` | [00 People and roles](manual/00-roles-and-access.md#people-and-roles) | smoke: System pages' data | — |
| S5 | Read database sizes and counts | `/admin/[tenant_slug]/system/db-stats` | — | smoke: System pages' data | — |
| S7 | Run Paystack: test checkout, refunds, partner payouts, notices, a test booking, and cancel it for the guest | `/admin/[tenant_slug]/system/payments` | [03 Payments console](manual/03-payments-console.md) | smoke: payment endpoints are admin-only<br>scripts/payment-check.mjs<br>scripts/two-factor-check.mjs<br>scripts/cancel-check.mjs<br>tests/unit/payments/paystack-webhook.test.ts<br>tests/unit/booking/cancel.test.ts | Booking A, B, C, D, E, J; Two-step D |
| S8 | Check each theme's look and wording, and which bookable themes have bundle items not on sale | `/admin/[tenant_slug]/system/themes` | [07 Themes](manual/07-themes.md) | smoke: themes are public<br>smoke: a bookable theme's bundle item off sale<br>tests/unit/themes/theme-skin.test.ts | Theme editing A, H |
| S15 | Edit a theme as a draft, preview it on a phone and publish it: wording, photos, look, bundle, add-ons, questions, status; history | `/admin/[tenant_slug]/system/themes/[slug]` | [07 Themes](manual/07-themes.md#edit-a-theme) | smoke: System → Themes<br>tests/unit/themes/theme-rules.test.ts | Theme editing A–G |
| S9 | Tune the points the planner gives stays | `/admin/[tenant_slug]/system/suggestions` | [04 Platform switches](manual/04-platform-switches.md) | smoke: System → Suggestions | Planner U |
| S10 | Run the Test Lab: testers, read the master test plan, rounds, review, pay | `/admin/[tenant_slug]/system/test-lab` | [12 Test Lab](manual/12-test-lab.md) | scripts/test-lab-check.mjs<br>tests/unit/testlab/test-plans.test.ts<br>tests/unit/testlab/lab-issue.test.ts | Test Lab A, F, H, I, J |
| S11 | Upload and manage files | `/admin/[tenant_slug]/files` | — | smoke: Files page | — |
| S12 | Preview a draft on the guest site | `/experiences/[slug]` | [08 Your own pages](manual/08-guest-site.md#your-own-pages) | smoke: draft products and placeholder partners stay hidden | — |
| S13 | See what AI assistants bring by month: visits, API and MCP calls, bookings | `/admin/[tenant_slug]/system/ai-traffic` | [22 AI and agents](manual/22-ai-and-agents.md) | smoke: System → AI and agents<br>scripts/flow-check.mjs<br>tests/unit/catalogue/ai-traffic.test.ts | Booking P |
| S14 | Find what we hold for a phone number or email, give the guest a copy, or forget them (anonymised, never deleted); guests forgotten by themselves 24 months after their last trip or sign-up | `/admin/[tenant_slug]/system/guests` | [19 Guests and data](manual/19-reports-and-guest-data.md#guests-and-data-82brands) | smoke: a guest's data and the monthly totals<br>smoke: the monthly retention job<br>scripts/api-cross-tenant.mjs<br>tests/unit/booking/retention.test.ts | Reports B, C |

## Starter pages still in the app (D): sample data until real, or to remove

Pages NuxtLayersStarter brought with it that show sample data or nothing Senchi uses. They stay listed so the coverage test sees them. Notification settings, the pricing and upgrade pages and the migration page were removed in #366 (D117). Home, Inbox and Customers keep their interface with a "Sample data" label until they show our data (D108); the profile page (D5) is now A14.

| ID | What they can do | Route | Manual | Check | Plan |
| --- | --- | --- | --- | --- | --- |
| D2 | Inbox with sample mail, labelled "Sample data" until messages arrive (#43) | `/admin/[tenant_slug]/inbox` | — | loads<br>smoke: the starter's sample pages say so | — |

## Gaps

Rows whose behaviour no automated check proves. Each has an issue that adds a check or removes the page.

| Row | What's missing | Issue |
| --- | --- | --- |
| A14 | Linking Google (the smoke test runs without Google) | #367 |
| D2 | Real messages in Inbox | #43 |
