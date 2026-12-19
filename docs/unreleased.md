# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections testers should run again: one line per plan naming its file, `- [Senchi test plan: payouts](test-plans/payouts.md): A, F (new)`, and only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections (D159).
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

**The AI concierge, off until switched on** <!-- for: tester -->
- When it's switched on, the planner's talk box answers anything it can't do itself with an AI helper: prices from the quote engine, a change to the plan you can undo, a link to another occasion's plan, or a person on WhatsApp. It's off on the test site until the model test has passed (#61).

**The AI concierge: switch, budget and conversations**
- System → Concierge: whether it's on and why not, this month's spend against the cap (GH₵500 to start), the cap and rates (two-step sign-in and a reason), and the last 30 days' conversations to read, each read audited (#61).
- `scripts/concierge-model-test.mjs` and Actions → Concierge model test run the blind model test (D252).
- **Privacy notice:** a new section, The AI helper in the planner: who runs the model and where, what it gets (words without contact details, and the plan on screen), 30 days kept, reads recorded; the planner paragraph says words it answers are sent (privacy-2026-12-19-a9e2111a).

**For guests** <!-- for: everyone -->
- **Leave this plan** now takes your comments off the plan too, with your name and number (#603, D260). The privacy notice says so (privacy-2026-12-19-3c78438a).
- The trip card and the booking page show a pick-up at the time you booked, not a guessed 09:00 (#566).

**For guests and AI assistants** <!-- for: everyone -->
- The privacy notice says that an AI assistant can make a booking for you with the details you give it, that its name is kept with the booking, and that you agree to the terms and pay on our page yourself (#467). Its version changes with the words.
- One phone or email can have at most 3 bookings waiting to be paid for the same stop; a fourth is refused until one is paid or its hold runs out (#496).
- Each experience in the public API and the assistant tools now says where it is (latitude and longitude, sometimes the town's), so assistants can sort by distance (#540).

**Guests and data**
- System → Guests and data finds the shared trip plans a phone number joined, puts them in the guest's copy, and forgets their part after the trip (#515). Plan: reports and guest data, C3 and C6 changed, D new (sys-admin only).
- **Forget this guest** also destroys the photos and clips they added to their trips' albums, with their hearts, album keys and anniversary note; the search counts them under each plan (#589, D259). The privacy notice says so (privacy-2026-12-19-82daae34). Plan: reports and guest data, D1 changed, D5 and D6 new (sys-admin only).
- Guests and data also finds a surprise's guest of honour by the number organisers gave (kept only as a keyed hash): their copy has the name and words the organisers wrote for them, and after the trip **Forget** clears the surprise from its plan with their album photos (#604, D266). The privacy notice says so (privacy-2026-12-19-9df67335). Plan: reports and guest data, D7 and D8 new (sys-admin only).

**Reports** <!-- for: host -->
- Reports and its CSV for Money OS now show what affiliates are owed and paid each month, and Kept takes affiliates' shares off as it does partners' (#609). The two new CSV columns are last; the Kept figure falls by affiliates' shares.

**Partners** <!-- for: partner -->
- Your money: a partner that is also an affiliate now sees what it is owed and was paid as an affiliate, and its affiliate statements, apart from its partner payouts (#610).

**Themes** <!-- for: sys-admin -->
- When a bookable occasion first has a bundle item that isn't on sale, the attention addresses get one email, and one more if it is still missing three days later; the red badge in System → Themes stays (#485).

**Weather moves** <!-- for: tester, host, partner -->
- A guest can ask to move a weather-hit stop even when the partner has no login yet: you're emailed, call the partner, and record **Yes, move it** or **No, keep** on the booking's page (#536).
- Guests are told the answer to a move by text and email, whoever answers.

**Weather changes: the next day or an indoor swap** <!-- for: everyone -->
- When the forecast spoils an outdoor stop, the booking page offers **Keep <day> dry**: the same stop on the next day (on a trip's last day, with one more night at the stay), or a swap for an indoor stop that day. Each shows its price difference before you ask (#590).
- Everyone whose places change says yes first; nothing is held or charged until then. If it costs more, it's held for you until a time shown, and it's yours once you pay the difference. If it costs less, what the terms give back is sent to you.

**Weather changes for hosts and partners** <!-- for: tester, host, partner -->
- Partners answer a weather change on their Home: **Yes, we can** or **No, keep it as it is** (#590).
- On a booking's page, **Weather changes** shows who must say yes and who has; owners and admins record the answer for a partner with no login or for your own room or stop, and send money a change owes back, with two-step sign-in. You're emailed when one is waiting to be sent.
- When System → Weather leaves a late or second payment for a change to you, the card shows it with **Refund GH₵…** (two-step sign-in, in full, once), and you're emailed once (#651).

**System → Weather**
- The calls a weather change runs on are settings, each defaulting to how it was built: a late or second payment refunded by itself or raised for the host, groups paying in shares (off until #642), time to pay (24 hours) and the hours before the stop (2), what a swap gives back (its terms, in full, or a percentage), swaps offered (3) and next-day moves (1). Two-step sign-in, a reason and a history; a change keeps the rules it was asked under (#651, D268). Plan: weather, H new (sys-admin only).

**Companies, rate cards and invoices** <!-- for: tester, host -->
- **Companies** in the menu: keep each company that books team days, with its name, address and TIN for invoices.
- **Rate cards**: the prices agreed with a company for up to a year. A company's booking starts its quote at them, and a price below what a product costs us isn't saved.
- **Invoices**: on a booking named for a company, issue its invoice with their purchase-order number and download it as PDF; the company can download it from the booking's link too. Issue it again when the booking changes (the old one becomes void) or void it with a reason. Each shows paid, part paid or unpaid.
- **Company booking links** (#585): make a company a booking link on its page and send it to them; its people book through it at the company's rate card prices, and each booking is in the company's name.
- **Email an invoice** (#584): on the booking's Company card, **Email it** sends the invoice in force to the company's billing email with the PDF attached and the pay link; held in the outbox until messages are live, and recorded in the history.
- **Credit** (#583): 82Brands can give a company credit terms (net days after the trip, a credit limit). Owners and admins then confirm its booking on credit once the invoice is issued, and it pays by the due day by the invoice's link or bank transfer, which 82Brands records. Overdue bookings show on Today and stop further credit.
- **Team trips linked to a company** (#614): name the company on a team trip's booking and the plan, split, receipt and invoice use its record's name; the invoice after the split bills the company's share only. A company can have a team allowance per person that a linked trip with no budget takes, and its page lists its trips with what it paid towards each.

**Taxes in the rest of the totals** <!-- for: tester, host -->
- While a tax is on, the planner's total and Keep or skip say what they include ("including GH₵86.77 in taxes and levies"), and a group's booking says what the total and each share include.
- Refund receipts say what the refund takes back of each tax.
- Gift cards taxed at the sale show their taxes on /gift before paying; a booking paid by such a card says that part's taxes were charged when the card was bought.
- Withholding: a partner that is also an affiliate has one year's threshold for both, its payouts and its affiliate earnings.

**Withheld for GRA**
- System → Taxes lists what was withheld each month by payee, payouts and affiliate payments together, with the day to remit it to GRA and a CSV for Finance (taxes test plan G, sys-admins).
- Each payee's TIN or Ghana Card PIN, as GRA's withholding return asks: shown on the list (or **Add TIN**), set with two-step sign-in, and in the CSV (#606; taxes test plan G6, G7, sys-admins).

**Gift card monthly totals**
- System → Gift cards and codes shows gift cards by month for Finance (sold, rewards, spent, refunded back, refunded to buyers, expired, held at the month's end) with a CSV for Money OS (gift cards and codes test plan I, sys-admins).

**Affiliates on the payout list** <!-- for: tester, host -->
- Payouts lists affiliates too, marked **Affiliate**: each month their earnings from the month before join their payout once they reach the smallest monthly payout. Pay it by hand or with Pay now, like a partner's.
- Monthly statement: pick an affiliate to download theirs as PDF or CSV (payouts test plan F, sys-admins).

**Paying together** <!-- for: everyone -->
- On a split bill, everyone in the group sees who has paid; amounts are the organisers' (and your own) unless an organiser shows them to everyone. Each person paying gets a text (Ghana numbers, until WhatsApp) when the bill is split and 3 hours before the deadline, and organisers can remind someone, or everyone who hasn't paid, once every 6 hours (#102).
- Team budgets: a company paying for a team trip sets an allowance per person (or a budget for the team); everyone sees how far their choices go over it, the company pays up to it in one payment with one receipt, and each person pays anything over it themselves (#103).
- A day the host prices (a team day-out, a large group) can be split once the quote comes, with everyone paying by the quote's last day at the latest (#534).
- On a split bill, the organiser's booking page asks for their own share, the amount Paystack then asks for, and says **You've paid your part** once it's in; it showed a wrong amount (often GH₵0) and no Pay button. A gift card on a split bill pays what's due now, as Paystack would (#600).

**Quotes** <!-- for: host -->
- A quote a group has split between its members can't be priced again, have its stops changed or move to another day: cancel it and ask the group to book again (#534).

**Memories** <!-- for: tester, host -->
- **Memories, the group's album:** from the trip's first day, members of a shared plan open **Memories** from the group page: everyone on the trip adds photos and clips from their phone or its camera, sees the best of the day and everything newest first, hearts, saves, marks **Not in our story** and removes their own (organisers any). Only the people on the trip see it, never Senchi, the host or partners; it is deleted 13 months after the trip, and **Save all** downloads the lot until then. With no signal, the phone keeps what was added and sends it later (#133, D208 to D211, D240, D243).
- **The photographer's set:** a partner whose product **delivers photos to the group's album** (Catalogue) adds its photos and clips from **Trips → Photos for the group**, from the trip's first day; guests see them under **From your photographer**, can **Save the set** and **Show them in the main album**, but only the photographer can take them back (#587). The privacy notice says so (privacy-2026-12-19-6ece6118).
- **The guest of honour of a surprise** can see the album: an organiser taps **Invite (name)** in the album and sends them a link that opens it once, on their phone, for 7 days (#588, D258). The privacy notice says so (privacy-2026-12-19-08ec87f8).
- **Privacy notice:** Memories is now open, for the people who joined by the trip's last day; each phone's key is also kept as a cookie only the album reads; hidden details are removed from photos and clips when they arrive; hearts and marks are kept; leaving the plan closes the album (privacy-2026-12-19-76a9c8fc).

**Back office** <!-- for: host, partner -->
- Buttons and menus that showed only an icon now have names a screen reader reads out, tables that scroll sideways can be scrolled from the keyboard, links in text are underlined, and the blue role badges and coloured notices are easier to read (#471).
- The back office's ember is a shade deeper, so its pale-tinted badges and notices are easy to read on grey panels too (#595).

**Stays** <!-- for: tester, host -->
- A stay's page has **Who it suits**: the occasions, feel, price band, booked-together key and Best for that the planner reads to suggest it (#208).

**Landing at Kotoka** <!-- for: everyone -->
- Starting from Kotoka airport, your plan begins with the airport pick-up in place of the drive from Accra: give each flight number and when it lands, how many people, children's seats and big bags, and each arrival gets its own car or cars and price. **Someone else lands at another time** adds another arrival. A stop a late flight pushes into the night says so, and booking needs every flight. Your booking page shows the flights (#540).
- **Privacy notice:** for an airport pick-up, the people, children's seats and big bags on each flight are sent to price it; the flight number and landing time only when you book; drivers get them to meet the flight; flight numbers are removed with your name after 24 months (privacy-2026-12-19-3a815105).
- **Where are you starting from?** lists the places under their regions, and starts you at Kotoka if you're coming home for Homecoming. Once Diaspora homecoming opens, its plans start at the airport when you haven't chosen a place.

**Airport pick-ups** <!-- for: tester, host, partner -->
- A car transfer can be an airport pick-up (Catalogue: **Picks up from the airport**, **Big bags a car**, **Children's seats**, **Minutes after landing**). Each arrival is its own line on the booking with its flight, which staff see on the booking and the driver on Home, Trips and Today. A quote prices a pick-up as one row and shares it between its arrivals. "Test driver: Airport Cars" has a test pick-up to try.

**Retest**
- [Senchi test plan: weather](test-plans/weather.md): D (new), E (new), F (new), G (new)
- [Senchi test plan: companies and invoices](test-plans/companies-invoices.md): A, B, C, D (new)
- [Senchi test plan: taxes](test-plans/taxes.md): F (new)
- [Senchi test plan: groups](test-plans/groups.md): K (new)
- [Senchi test plan: groups](test-plans/groups.md): K (new), L (new)
- [Senchi test plan: groups](test-plans/groups.md): K (new), L (new), M (new)
- [Senchi test plan: memories](test-plans/memories.md): A (new), B (new), C (new), D (new), G
- [Senchi test plan: groups](test-plans/groups.md): G13 (new), G14 (new); Phone A is a sys-admin until booking opens
- [Senchi test plan: the planner](test-plans/planner.md): AL (new)
- [Senchi test plan: guest booking](test-plans/guest-booking.md): H (H5 changed)
- [Senchi test plan: companies and invoices](test-plans/companies-invoices.md): A, E (new)
- [Senchi test plan: companies and invoices](test-plans/companies-invoices.md): A, E (new), F (new)
- [Senchi test plan: companies and invoices](test-plans/companies-invoices.md): A, E (new), F (new), G (new)
- [Senchi test plan: companies and invoices](test-plans/companies-invoices.md): A, E (new), F (new), G (new), H (new)
- [Senchi test plan: groups](test-plans/groups.md): L
- [Senchi test plan: memories](test-plans/memories.md): H (new), G (G1 changed)
- [Senchi test plan: groups](test-plans/groups.md): E (E4 changed)
- [Senchi test plan: memories](test-plans/memories.md): E (new: E4, E5; E1 to E3 rewritten)
- [Senchi test plan: AI agents](test-plans/ai-agents.md): A
- [Senchi test plan: near you](test-plans/near-you.md): C, D (new), E (new)
- [Senchi test plan: concierge](test-plans/concierge.md): A (new), B (new), C (new), D (new), F (new)
