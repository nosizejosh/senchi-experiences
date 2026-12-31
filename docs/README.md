# Documentation

Start here. Each folder has one job; when a flow changes, the pull request that changes it updates the matching page (CLAUDE.md rule 10).

| Folder or file | For | What it holds |
| --- | --- | --- |
| `manual/` | People using the app (82Brands staff, host owners and staff, later partners) and AI agents acting for them | How each screen and flow works, step by step |
| `code/` | Developers and AI coding agents | How the code is built: architecture, auth, database, permissions, platform model, security, payments |
| `feature-map.md` | Everyone, testers and agents | Every feature by ID: its route, manual section, the check that proves it, its test-plan sections, and the gaps (D90) |
| `decisions.md`, `decisions/` | Everyone | Approved decisions: D1 to D213 in `decisions.md`, then one file each in `decisions/` (D214). The reason behind any rule |
| `PRD.md`, `TRD.md`, `build-plan.md` | Everyone | What Phase 0 delivers, how, and when. Status lives in GitHub Issues (D26) |
| `releases.md`, `unreleased/` | Everyone | What each tagged release contains (D28), and what's on the test site but not released yet, one file per pull request (D379). Together they are the app's What's new (D93) |
| `learnings.md` | Developers and agents | Every bug that cost time, its cause, and what now catches it |
| `paystack-test-guide.md` | 82Brands staff | The Paystack test run (also in `manual/03-payments-console.md`) |
| `test-plans/` | 82Brands staff, testers (through the app), Claude | The master test plan: one file per area, loaded by the Test Lab (D156); format in its README |
| `brand-shortlist.md` | Josh | Brand name options with domain checks (#21). Chosen on 25 Dec 2026: Show Up And Go (D355) |

## The manual

1. [Roles and who sees what](manual/00-roles-and-access.md)
2. [Signing in, switching organisations, your password](manual/01-signing-in.md)
3. [Organisations: hosts, partners, join history, becoming a host](manual/02-organisations.md)
4. [Payments console: checkout, refunds, payouts with OTP, webhook events](manual/03-payments-console.md)
5. [Platform switches (Railway variables that change behaviour)](manual/04-platform-switches.md)
6. [Security: what protects the app and what to do in an incident](manual/05-security.md)
7. [Audit log: who did what, and how to find it](manual/06-audit-log.md)
8. [Themes: checking a theme's look](manual/07-themes.md)
9. [The guest site: pages, sign-ups, previews](manual/08-guest-site.md)
10. [Catalogue: partners, products, prices and publishing](manual/09-catalogue.md)
11. [The guest app: installing, updates, offline and rolling back](manual/10-guest-app.md)
12. [Payment terms: deposits, balances and how to change them](manual/11-payment-terms.md)
13. [Test Lab: paid testers and test plans](manual/12-test-lab.md)
14. [Running a test round](manual/13-lab-rounds.md) (testers)
15. [Reporting a test, and a failure with evidence](manual/14-lab-reporting.md) (testers)
16. [Your pay](manual/15-lab-pay.md) (testers)
17. [Using Help and What's new](manual/16-help.md)
18. [AI and agents: what assistants send and book](manual/17-ai-and-agents.md)
19. [Bookings: Home, finding a booking, quotes and cancelling](manual/17-bookings.md) (hosts)
20. [Payouts: paying partners, pay now, statements](manual/18-payouts.md) (hosts)
21. [Reports and guest data: monthly totals, a guest's copy, forgetting a guest](manual/19-reports-and-guest-data.md) (hosts)
22. [Offer codes: the launch code, minimum spend, changing a code](manual/20-offer-codes.md)
23. [Files: your organisation's documents and photos](manual/24-files.md) (owners and admins)
24. [Gift cards, referral codes and affiliates: what guests see and how to set the rules](manual/25-gift-cards-and-codes.md)
25. [Taxes: what's in a price, what guests see, and withholding on payouts](manual/30-taxes.md)
26. [Companies: rate cards and invoices](manual/31-companies-and-invoices.md) (hosts)
27. [The concierge: switching it on, its budget, and reading what it said](manual/32-concierge.md)
28. [Signing up to sell your stays and experiences](manual/33-signing-up-to-sell.md) (applicants, hosts, partners)
29. [Writing and changing your experiences](manual/34-your-experiences.md) (partners, hosts)
30. [WhatsApp: switching it on, the messages, and answering guests in the Inbox](manual/35-whatsapp.md)
31. [Your brand on your pages](manual/36-host-brand.md) (hosts)
32. [In-stay ordering and the host app: the card in each flat, orders, no signal](manual/37-in-stay-ordering.md) (hosts)
33. [Treasure trails and Look around](manual/38-treasure-trails.md) (hosts, partners)
39. [Go hunts](manual/39-go-hunts.md) (sys-admins)
40. [People around](manual/40-people-around.md) (sys-admins, hosts)
41. [Tour organisers](manual/41-tour-organisers.md) (sys-admins)
42. [Activity: what happened, and who did it](manual/42-activity.md) (hosts, partners)
43. [Scouts](manual/43-scouts.md) (sys-admins)
73. [The pipeline: companies, institutions, organisers and sponsors to win](manual/73-pipeline.md) (sys-admins)
82. [Trip days: who is on duty, what trips need, and what to do when one goes wrong](manual/82-trip-days.md) (sys-admins)
77. [The atlas: every experience we know of](manual/77-atlas.md) (sys-admins)
78. [Packs to check: from a scout's pack to a tried product](manual/78-packs-to-check.md) (sys-admins)
84. [Starter places: open data, until scouts prove it](manual/84-starter-places.md) (sys-admins)
90. [Channel cost: what a booking costs to win, and pausing ads that cost too much](manual/90-channel-cost.md) (sys-admins)
76. [Playbooks and approvals: what the rules do, and what waits for a yes](manual/76-playbooks.md) (sys-admins)
83. [Corrective actions: until it can't happen the same way again](manual/83-corrective-actions.md) (sys-admins)
34. [Reviewing, merging and releasing: what Josh does and what runs itself](code/18-git-flow.md#who-does-what)

The same pages are the app's Help (`/admin/<organisation>/help`, `/lab/help`), each shown only to the people in its frontmatter's `audience` (D92, `code/36-in-app-manual.md`).


## Code reference added for this project

- [15 Platform, tenants and partners](code/15-platform-tenants-partners.md)
- [16 Security baseline](code/16-security-baseline.md)
- [17 Payments and payouts](code/17-payments-and-payouts.md)
- [18 Git flow: branches, commits, pull requests, releases](code/18-git-flow.md)
- [19 Themes seed: fields, rules, writing guidance](code/19-themes-seed.md)
- [20 Catalogue schema and seeds: tables, owners, RLS, database rules, launch partners, presets](code/20-catalogue-schema.md)
- [21 Theme skins: tokens, CSS variables, fonts, the themes API](code/21-theme-skins.md)
- [22 Guest pages: routes, interest sign-up, drafts, booking switch](code/22-guest-pages.md)
- [23 Catalogue admin: pages, host API, pricing and publishing rules](code/23-catalogue-admin.md)
- [24 GEO and search: sitemap, robots.txt, llms.txt, JSON-LD](code/24-geo-and-search.md)
- [25 Design system in code: tokens, modes and Nuxt UI](code/25-design-system.md)
- [26 Quote engine: pricing a day for a group](code/26-quote-engine.md)
- [27 Planner: the day against the sky](code/27-planner.md)
- [28 The installable guest app: manifest, service worker, updates, kill switch](code/28-guest-app.md)
- [29 Saved lists: hearts, named lists, sharing and save counts](code/29-saved-lists.md)
- [30 Quality gates: axe, Lighthouse and compression in the smoke test](code/30-quality-gates.md)
- [31 Public API v1: occasions, experiences, partners and availability](code/31-public-api.md)
- [32 Text and languages: vue-i18n in the back office only, adding text, bringing languages back](code/32-i18n.md)
- [33 Test Lab: paid remote testers, plans, access and personal data](code/33-test-lab.md)
- [34 Bookings: submit, holds, idempotency, the guest's link](code/34-bookings.md)
- [35 One-way doors: what can't be undone, its hard block, its check, and Josh's review](code/35-one-way-doors.md)
- [36 In-app manual and What's new: Help from docs/manual, audiences, the ? button, release notes](code/36-in-app-manual.md)
- [37 Motion and media: motion moods, the postcard-to-page transition, hero photos and clips, Data and motion](code/37-motion-and-media.md)
- [38 Payouts: the Monday list, paying partners by hand or Paystack transfer, monthly statements](code/38-payouts.md)
- [39 Reports and guest data: monthly totals by occasion, finding, copying and forgetting a guest](code/39-reports-and-guest-data.md)
- [40 Staging: where testers test, what it runs on, its cost and Josh's set-up steps](code/40-staging.md)
- [41 Theme editor: drafts, checks, publishing, history, the preview, and the seed leaving edited themes alone](code/41-theme-editor.md)
- [42 Production: where real guests book, how the code tells it from staging, the live-key block, its cost and Josh's set-up steps](code/42-production.md)
- [43 Partner logins: who answers, what partners see, the notice, the routes and pages](code/43-partner-logins.md)
- [44 Groups: shared trip plans, who may do what, versions, questions, the SMS code, data and checks](code/44-groups.md)
- [45 Gift cards, referral codes, affiliates and offer codes: settings, the card ledger, paying, refunds, the hourly job](code/45-gift-cards-and-codes.md)
- [46 Weather-aware plans: forecasts, the warning, moves and the partner's answer](code/46-weather.md)
- [47 Near you, anywhere: travel times, the /near pages, planning from abroad](code/47-near-you.md)
- [48 Guest help: /help, one page per answer, from the manual's guest pages](code/48-guest-help.md)
- [49 Memories: a group trip's private album, who sees it, removing, the 13 months, the story and its public link](code/49-memories.md)
- [50 Trip companion: the day itself, partner taps, check-in, share my trip](code/50-trip-companion.md)
- [51 Taxes and withholding tax: the settings, splitting a price, where taxes go, withholding on payouts](code/51-taxes.md)
- [52 Companies, rate cards and invoices: the tables, the floor, the quote's start, the invoice series](code/52-companies-and-invoices.md)
- [53 The AI concierge: the talk bar, the tools, the model, the cap, the model test](code/53-concierge.md)
- [72 The AI gateway: one door to a model, the desks, their tools, caps, tasks and test sets](code/72-ai-gateway.md)
- [54 Weather changes: the next day or an indoor swap, priced, held, paid or refunded](code/54-weather-changes.md)
- [55 Business rules: every number the business could want different, where it lives, and the batches that make each a setting](code/55-business-rules.md)
- [66 Channel calendars: Airbnb, Booking.com and others read and given by iCal, and nights sold twice](code/66-channel-calendars.md)
- [62 In-stay ordering and the host app: cards, passes, orders, taps, the host app offline](code/62-in-stay.md)
- [57 Treasure trails, clips and Look around: the camera view, the editor, publishing, no signal, 360 photos, the site visit](code/57-trails-and-look-around.md)
- [67 Go hunts: opening one, words on cards, the server's clock, what a player is never sent](code/67-go-hunts.md)
- [68 People around: who has it, what one guest is given of another, tables, the chat, reports, forgetting](code/68-people-around.md)
- [69 Traceability: the one event log, what an event may hold, the ids it is pulled by](code/69-traceability.md)
- [70 Tour organisers: the account, a trip open to join, what a stranger is given, numbers by a tick](code/70-organisers.md)
- [76 Playbooks and approvals: what the app does when a rule is crossed, its levels, its actions and the undo; a partner's instant booking, paused; the inbox, its kinds and the seal](code/76-playbooks.md)
- [71 The rulebook: business limits as numbered rules, reading one, adding one, levels and owners, the measures worked out for them, and the costs, cash and ad spend people enter](code/71-rulebook.md)
- [73 The pipeline: leads, whose they are, a quote's time, winning one as a Company, the CSV](code/73-pipeline.md)
- [81 The Sales desk: pages a person pastes, drafts held to the engine's price, the inbox, the hourly look, the week's batch](code/81-sales-desk.md)
- [74 Scouts: a role refused by default, areas, prospects, packs and the phone](code/74-scouts.md)
- [82 Trip days: the board, chasing a stop, the duty roster and its calls, drivers, incidents and runbooks](code/82-trip-days.md)
- [77 The atlas: entries, stages, merging, the grid, who may see a contact](code/77-atlas.md)
- [78 From a sent pack to a tried product: the call, the test, who may, the draft](code/78-verify-and-test.md)
- [79 Places and roads: one service, any map company, what is kept, what it costs](code/79-places.md)
- [75 The control room: each rule's number against its limit, the gates and stop rules, what is behind a figure, the week, the risk register and dated papers](code/75-control-room.md)
- [83 Corrective actions: what opens one, its steps and clocks, what closes it, and what shows that a fix held](code/83-corrective-actions.md)
- [90 Channel cost: a campaign held to what its product leaves us, R9 where it is logged, Meta's spend and the ad set it may pause](code/90-channel-cost.md)
- [84 Starter places: open data scouts check, how each becomes ours, and how to work with the table](code/84-starter-places.md)
- [56 The host brand add-on: what it changes, where it lives, who may do what](code/56-host-brand.md)
- [58 WhatsApp: the sender, the templates, partners' Yes and No, and chats](code/58-whatsapp.md)
- [93 Come-back messages: who is due one, the first yes, and what stops one](code/93-come-back-messages.md)

Files `code/00` to `code/14` come from NuxtLayersStarter. Where they mention billing, plans, Stripe, Polar or subscriptions they no longer apply; where they disagree with 15 to 17 or with `decisions.md`, those win.
