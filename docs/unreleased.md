# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections testers should run again: one line per plan naming its file, `- [Senchi test plan: payouts](test-plans/payouts.md): A, F (new)`, and only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections (D159).
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

**For guests** <!-- for: everyone -->
- The trip card and the booking page show a pick-up at the time you booked, not a guessed 09:00 (#566).

**For guests and AI assistants** <!-- for: everyone -->
- One phone or email can have at most 3 bookings waiting to be paid for the same stop; a fourth is refused until one is paid or its hold runs out (#496).

**Guests and data**
- System → Guests and data finds the shared trip plans a phone number joined, puts them in the guest's copy, and forgets their part after the trip (#515). Plan: reports and guest data, C3 and C6 changed, D new (sys-admin only).

**Weather moves** <!-- for: tester, host, partner -->
- A guest can ask to move a weather-hit stop even when the partner has no login yet: you're emailed, call the partner, and record **Yes, move it** or **No, keep** on the booking's page (#536).
- Guests are told the answer to a move by text and email, whoever answers.

**Companies, rate cards and invoices** <!-- for: tester, host -->
- **Companies** in the menu: keep each company that books team days, with its name, address and TIN for invoices.
- **Rate cards**: the prices agreed with a company for up to a year. A company's booking starts its quote at them, and a price below what a product costs us isn't saved.
- **Invoices**: on a booking named for a company, issue its invoice with their purchase-order number and download it as PDF; the company can download it from the booking's link too. Issue it again when the booking changes (the old one becomes void) or void it with a reason. Each shows paid, part paid or unpaid.

**Taxes in the rest of the totals** <!-- for: tester, host -->
- While a tax is on, the planner's total and Keep or skip say what they include ("including GH₵86.77 in taxes and levies"), and a group's booking says what the total and each share include.
- Refund receipts say what the refund takes back of each tax.
- Gift cards taxed at the sale show their taxes on /gift before paying; a booking paid by such a card says that part's taxes were charged when the card was bought.
- Withholding: a partner that is also an affiliate has one year's threshold for both, its payouts and its affiliate earnings.

**Withheld for GRA**
- System → Taxes lists what was withheld each month by payee, payouts and affiliate payments together, with the day to remit it to GRA and a CSV for Finance (taxes test plan G, sys-admins).

**Gift card monthly totals**
- System → Gift cards and codes shows gift cards by month for Finance (sold, rewards, spent, refunded back, refunded to buyers, expired, held at the month's end) with a CSV for Money OS (gift cards and codes test plan I, sys-admins).

**Affiliates on the payout list** <!-- for: tester, host -->
- Payouts lists affiliates too, marked **Affiliate**: each month their earnings from the month before join their payout once they reach the smallest monthly payout. Pay it by hand or with Pay now, like a partner's.
- Monthly statement: pick an affiliate to download theirs as PDF or CSV (payouts test plan F, sys-admins).

**Paying together** <!-- for: everyone -->
- On a split bill, everyone in the group sees who has paid; amounts are the organisers' (and your own) unless an organiser shows them to everyone. Each person paying gets a text (Ghana numbers, until WhatsApp) when the bill is split and 3 hours before the deadline, and organisers can remind someone, or everyone who hasn't paid, once every 6 hours (#102).
- Team budgets: a company paying for a team trip sets an allowance per person (or a budget for the team); everyone sees how far their choices go over it, the company pays up to it in one payment with one receipt, and each person pays anything over it themselves (#103).
- A day the host prices (a team day-out, a large group) can be split once the quote comes, with everyone paying by the quote's last day at the latest (#534).

**Quotes** <!-- for: host -->
- A quote a group has split between its members can't be priced again, have its stops changed or move to another day: cancel it and ask the group to book again (#534).

**Memories** <!-- for: tester, host -->
- **Memories, the group's album:** from the trip's first day, members of a shared plan open **Memories** from the group page: everyone on the trip adds photos and clips from their phone or its camera, sees the best of the day and everything newest first, hearts, saves, marks **Not in our story** and removes their own (organisers any). Only the people on the trip see it, never Senchi, the host or partners; it is deleted 13 months after the trip, and **Save all** downloads the lot until then. With no signal, the phone keeps what was added and sends it later (#133, D208 to D211, D240, D243).
- **Privacy notice:** Memories is now open, for the people who joined by the trip's last day; each phone's key is also kept as a cookie only the album reads; hidden details are removed from photos and clips when they arrive; hearts and marks are kept; leaving the plan closes the album (privacy-2026-12-19-76a9c8fc).

**Back office** <!-- for: host, partner -->
- Buttons and menus that showed only an icon now have names a screen reader reads out, tables that scroll sideways can be scrolled from the keyboard, links in text are underlined, and the blue role badges and coloured notices are easier to read (#471).

**For guests and AI assistants** <!-- for: everyone -->
- Each experience in the public API and the assistant tools now says where it is (latitude and longitude, sometimes the town's), so assistants can sort by distance (#540).

**Landing at Kotoka** <!-- for: everyone -->
- Starting from Kotoka airport, your plan begins with the airport pick-up in place of the drive from Accra: give each flight number and when it lands, how many people, children's seats and big bags, and each arrival gets its own car or cars and price. **Someone else lands at another time** adds another arrival. A stop a late flight pushes into the night says so, and booking needs every flight. Your booking page shows the flights (#540).
- **Privacy notice:** for an airport pick-up, the people, children's seats and big bags on each flight are sent to price it; the flight number and landing time only when you book; drivers get them to meet the flight; flight numbers are removed with your name after 24 months (privacy-2026-12-19-3a815105).
- **Where are you starting from?** lists the places under their regions, and starts you at Kotoka if you're coming home for Homecoming. Once Diaspora homecoming opens, its plans start at the airport when you haven't chosen a place.

**Airport pick-ups** <!-- for: tester, host, partner -->
- A car transfer can be an airport pick-up (Catalogue: **Picks up from the airport**, **Big bags a car**, **Children's seats**, **Minutes after landing**). Each arrival is its own line on the booking with its flight, which staff see on the booking and the driver on Home, Trips and Today. A quote prices a pick-up as one row and shares it between its arrivals. "Test driver: Airport Cars" has a test pick-up to try.

**Retest**
- [Senchi test plan: weather](test-plans/weather.md): D (new)
- [Senchi test plan: companies and invoices](test-plans/companies-invoices.md): A, B, C, D (new)
- [Senchi test plan: taxes](test-plans/taxes.md): F (new)
- [Senchi test plan: groups](test-plans/groups.md): K (new)
- [Senchi test plan: groups](test-plans/groups.md): K (new), L (new)
- [Senchi test plan: groups](test-plans/groups.md): K (new), L (new), M (new)
- [Senchi test plan: memories](test-plans/memories.md): A (new), B (new), C (new), D (new), G
- [Senchi test plan: AI agents](test-plans/ai-agents.md): A
- [Senchi test plan: near you](test-plans/near-you.md): C, D (new), E (new)
