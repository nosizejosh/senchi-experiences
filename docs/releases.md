# Releases

Newest first. Each release is a `release/X.Y.Z` branch merged into `master` and tagged `vX.Y.Z` (D28). Details for each item are in its pull request and issue.

## 0.7.0 — 24 Dec 2026 — WhatsApp, the flats on sale, and the biggest batch yet

Everything since 0.6.0, from 31 pull requests merged on 24 Dec: WhatsApp messages, partners' Yes and No and guests' chats in the Inbox (built, off until Meta's number); stays priced by weekday, weekend and peak, F5 sold whole or as its rooms, calendars shared with Airbnb and Booking.com both ways, and founding guests' invitations; ordering from a card in each flat; treasure trails and Look around; a dark back office and a host's own brand; companies' prices in the planner, reminders and cancellation on credit; guides and creators selling their own experiences; businesses applying to sell; the flight home, a photo for staff, a moment for each occasion, and the host's own booking rules. The test site's Retest list below is one list for all of it.

**Known gaps** <!-- for: tester, host -->
- WhatsApp stays off until Meta's business number and verification (#29); until then every message goes by SMS and email. The lawyer reads the new privacy section and the templates first.
- The AI concierge and Ask Help stay off until the model test with real keys, the Data Protection Commission registration and the lawyer's answer (D248 to D252, D269).
- Companies' credit terms, the TIN rule for GRA's list and the credit cancellation charge's tax treatment wait for Finance and the accountant (D254, D257, D287).
- Partners' shares at checkout, the first-day change without two-step sign-in, the signature moments and the GH₵10,000,000 company ceiling wait for Josh's answers in their pull requests (#719, #758, #761, #766).
- An older refund could be sent twice when Paystack's answer is lost (#752): fixed before live keys.
- The occasion "A stay by the Volta" keeps its name until Josh decides (#646).

**Your profile** <!-- for: tester, host, partner -->
- When Google sign-in is on, **Link Google** brings you back to your profile, which says you're linked, or which Google account to choose when the address was a different one (#697).

**A partner's own time to answer** <!-- for: tester, host, partner -->
- Catalogue → Partners → a partner has a **Time to answer** card: the owner can give one partner its own hours (1 to 12) in place of the Booking rules' for its asks from then on. It replaces **Confirm requests within (hours)**, which was saved but never used (#677).

**Editing products on sale** <!-- for: tester, host -->
- A product on sale whose rate is still an estimate, like Senchi's own test flats, can be edited again: its photos, words and who it suits save. A new rate still marked as an estimate is refused (#618).

**How long data is kept**
- System → Guests and data: how long guests' details, albums, shared plans, links, the AI helper's conversations and testers' screenshots are kept are settings, each defaulting to today's. What was given before a change keeps its period. The privacy notice says the numbers, and a change publishes a new version of it (#664, D282). Plan: Reports and guest data, E new (sys-admin).
- System's rule cards: the save box says what a change applies to again, instead of "current.applies" (#704).

**For guests** <!-- for: everyone -->
- The privacy notice now says how long your booking's link works, that a changed period never touches what you gave before it, and which version you are reading (#664).

**Splitting a booking** <!-- for: tester, host -->
- Someone who paid their share twice and got one payment back is now asked the right amount if they then cover a friend's share; before, the money sent back still counted, and the booking could be confirmed short. The same when a partner confirms the last stop: the booking is paid only once every share is in (#690).

**Your money for partners who are also affiliates** <!-- for: tester, host, partner -->
- **Paid as an affiliate** also shows what 82Brands paid you by hand, with its reference; before, it showed nowhere but the statement. Home's owed figure now counts affiliate payouts too, and says how much is which (#648).

**Booking for your company** <!-- for: tester, host -->
- Through a company's booking link, the planner's swap and add lists, the stays that fit and the Keep or skip cards show the company's agreed price, marked "(your company's price)", as the total does (#641, D285).
- The privacy notice now says that planning through a company's booking link keeps the link on the phone and sends it with prices and bookings (privacy-2026-12-24-4c4c2724).

**Companies on credit** <!-- for: tester, host -->
- While money is left on a booking on credit, the company gets its invoice again by email before the due day and after it (7 days and 1 day by default), once each. The booking's Company card says when each went, or why it couldn't (#633, D286).

**System → Reminders**
- Four new settings: how many days before and after the due day a company on credit is reminded (7 and 1; 0 for never), from what time (08:00) and up to how many days late (3) (#633, D286). Plan: companies and invoices, F10 to F13 new; reminders and offline, F1 changed (sys-admin only).

**System → Bookings: a booking on credit is cancelled**
- A new setting: Finance settles it by hand (the default, as today), or the app invoices the cancellation charge its terms keep, due by the company's net days, and lists the bank transfers to pay back, which a sys-admin records once sent. Agree the invoice and its taxes with Finance before switching it on (#632, D287). Plan: companies and invoices, J new.

**System → Bookings: companies and credit**
- The bounds of what a company can be given can now be raised, not only lowered: an allowance, team budget or credit limit up to GH₵10,000,000, a rate card for up to 24 months, credit up to 120 days after the trip. The defaults are as before, and raising one grants nothing by itself (#687, D289). Plan: companies and invoices, I9 and I10 new, I2 changed (sys-admin).
- On credit, the links that ask for payment (the invoice, the booking's email, a receipt, the one staff copy) work until 60 days after the due day when it is later than the trip; the privacy notice says so. A bank transfer above GH₵1,000,000 is recorded in parts.

**Weather changes for groups** <!-- for: tester, host -->
- A group paying in shares can keep its day dry too, once 82Brands switches it on: the organiser asks, and either pays what is more or each person pays their part on the group's plan. If a part is missing in time, nothing changes and every part goes back; a cheaper change gives each their own money back (#642, D288).

**System → Weather**
- **Groups paying in shares** now has its choices: not offered (the default, as today), the organiser pays what is more, or each pays their part. Plan: weather, I new; H1 and H3 changed (sys-admin).

**Partners** <!-- for: partner -->
- **Set where you're paid.** Under Your money, an owner or admin can set or change the mobile money your payouts go to, with two-step sign-in. A change waits a day before it is paid, and your owners and admins are emailed. It shows once 82Brands pays through Paystack (#67).

**Hosts** <!-- for: host -->
- **Paid at checkout, on Payouts.** Where 82Brands switches it on, Paystack sends a partner its share when the guest pays, close to the day. Payouts lists those shares and asks only for what's left. Off for now (#67).

**Businesses can apply to sell** <!-- for: tester -->
- When 82Brands opens sign-up, a business makes its own account and fills in **Your application**: what it sells, its licence and who to ring. It can't sell, or see any host page, until 82Brands approves it (#68).

**Your experiences** <!-- for: tester, partner -->
- Write an experience of your own with your price and days, and send it to your host. Change one you supply the same way: guests see the old one until your host accepts (#138).

**From partners, in Catalogue** <!-- for: tester, host -->
- What guides, cooks and other partners wrote for you, with what guests would pay. Take it on as a draft, send it back or decline it. It goes on sale only once you've tried it and published it (#138).

**Deciding who may sell** <!-- for: sys-admin -->
- A guide, cook or maker can apply too. Approving one makes it a partner of the host you choose (#138, D292).
- System → Organisations has **Applications**: approve with three checks ticked, send back or decline with a note, with two-step sign-in. A partner's request to become a host now always waits for you, even with sign-up open. Before you approve a host, agree how you'll pay it: the payout list pays partners only (#68, D291).

**Reports** <!-- for: tester, host -->
- Under the monthly totals, how often booked guests tapped **Plan it with your group**, by month and occasion. Only the number is kept, never whose booking it was (#320, D293). Plan: reports and guest data, E new (sys-admin only).

**System → Themes**
- Each occasion has its own **Plans start on** (Edit → Status): the weekday the planner opens on when the guest hasn't chosen. Every occasion keeps the day it had; System → Planner's last card is now **Ideas**, with the deck's size only (#679, D294). Plans: theme editing, I new; planner, AM (sys-admin only).

**Booking rules: your own group size and Today** <!-- for: tester, host -->
- **Settings → Booking rules** has **Group size and Today**: the largest group that books straight away (10), when a quote request turns red (24 hours) and how long before they fall due balances show (7 days). They're the platform's until your owner sets your own (#674, D295).
- Home's list is now **Balances coming due**.

**Booking for a big group** <!-- for: tester, host, partner -->
- For a group the host prices first, the planner says **Ask to book** and the Book screen says why and what the day usually comes to. It said "Hold my places and pay" before, though nothing was held (#702).

**System → Bookings: group size and Today**
- The three numbers moved to a card of their own, with the values and history they had. The review of any rule now says what a change reaches (some said "current.applies", #703). The API answers a quote with its host's own group size (1.4.0). Plans: back office, O new (O1 is backoffice); booking and payment T1, T6, T8.

**Your photo** <!-- for: tester, host, partner -->
- **Settings → Profile** has **Photo**: add, change or remove your own. It's cropped to a square and seen by your team and 82Brands, never by guests (#501, D296).

**A moment for each occasion** <!-- for: everyone -->
- Tap the Lake day-out's postcard and the water answers. When a booking is confirmed, its occasion plays a small moment of its own: caps for a graduation, balloons for a birthday, two rings for a honeymoon. The funeral weekend stays quiet, and Less motion turns them off (#360, D297). Plan: motion and media, G new.
- With **Less motion** on, the trip page no longer goes blank the first time a booking shows as confirmed (#727).

**The flight home, and flights for a group** <!-- for: tester, host, partner -->
- Flying home after the trip? The planner offers **Add the drop-off**: give your flight and I say when the car leaves, and the day ends at the airport (#644, D298).
- On a shared plan, each person adds their own **Flights**. Only they and the organisers see them, and the organiser's pick-up and drop-off start with everyone's.
- Drivers: a transfer can be **Drops off at the airport for the flight home** (Catalogue), and your card shows when your car leaves and for which flight. Plans: near you, F new (F6 is backoffice); groups, O new.

**Inbox** <!-- for: tester, host -->
- The sample mail is gone. Inbox will show guests' WhatsApp chats that need a person, once WhatsApp is switched on. Until then messages go by text and email as before. ([35 WhatsApp](manual/35-whatsapp.md))

**WhatsApp** <!-- for: sys-admin -->
- WhatsApp is built and switched off: booking messages, reminders, partners' Yes and No, and guests' chats (#43, #507, #61). System → Reminders shows its state, the templates and when messages go.

**A dark back office** <!-- for: tester, host, partner -->
- The menu under your name has **Appearance**: choose **Dark** for dark screens in the back office and partner pages. It stays light until you choose.

**Your own brand** <!-- for: host, tester -->
- A paid add-on: a host's own logo and colours on its pages, set up in Settings → Your brand, switched on and invoiced by 82Brands.

**More kinds of partner** <!-- for: tester, host -->
- A partner's **Type** in Catalogue now offers Photographer, Branded banner, Food trays and Laundry, for the occasions' add-ons.
- The Romantic weekend and Team day out questions no longer offer a photographer or a branded banner: no partner supplies them yet.
- **Retest:**
  - [Senchi test plan: back office](test-plans/back-office.md): Q (new)

**Treasure trails and Look around** <!-- for: tester, host, partner -->
- **Treasure trails:** an experience can have stories and viewpoints hidden along the way. **See the trail**, then **Start looking**: your phone shows where they are and each opens when you reach it. The view closes while you walk, and the camera goes off near water. Without the camera it's a ring that turns with you. **Practise where you are** works anywhere: try it on the experience called Guided gorge walk, a made-up test trail (#128).
- **Share what you found:** **Record** makes a short clip with no sound. It stays on your phone until you share it, save it or add it to your group's album (#129).
- **Look around before you book:** turn round inside a photo of the place. The test ones are ordinary wide photos and say so (#137).
- **Near me**, **Tell me when I arrive** and talking to the planner work in Chrome again: our own setting was blocking them (#705).
- **Privacy notice:** a new section on treasure trails and looking around (privacy-2026-12-24-4c4c2724).

**For hosts and partners** <!-- for: host, partner -->
- **Treasure trails** in a partner's menu, and **Treasure trail** on a product's page: write the trail, standing at each spot; the host publishes it once someone has walked it (#128).
- **Look around** on a product's page: up to 6 places, from a 360 photo, a phone panorama or a wide photo (#137).

**Treasure trails, for the platform** <!-- for: sys-admin -->
- System → Planner has a **Treasure trails** card (D306).

**In the flats** <!-- for: tester, host -->
- **Order from a QR card.** Guests staying in a flat scan its card and order breakfast, dinner, a celebration or a car, and pay there and then. They see each step until it's done, and get their money back for anything you can't do. Turn on a flat's card and choose the menu in **In-stay ordering** (#66).
- **The host app.** Today on your phone at `/host/<your organisation>`: new orders, arrivals and departures. It opens with no signal, keeps your taps and sends them when the signal returns (#66).
- **Orders from the flats** on Home: what guests ordered, red when nobody has seen it, and money to send back.

**Weekday, weekend and peak prices for stays** <!-- for: tester, host, partner -->
- A stay can cost more on weekend nights and on peak dates. Set the rates, the nights and the dates in Catalogue → the stay → Weekend and peak nights; guests see "from" and what each night costs, and their price adds up night by night ([Catalogue](manual/09-catalogue.md)).
- F2 and F3 (test listings) now cost GH₵704 a night, GH₵880 on Friday and Saturday nights and GH₵1,115 on peak dates.
- Partners are paid each night at the rate it had when the guest booked.

**A suite sold whole or as its rooms** <!-- for: tester, host -->
- A stay can be part of another: Catalogue → the room → Part of another stay. Booking the suite takes its rooms for those nights, and booking a room takes the suite ([Catalogue](manual/09-catalogue.md)).
- Nights already sold now say they're full in the planner, on Stays, in suggestions and to assistants, not only when a guest books.
- A paid quote now takes its stay's nights.
- New test listings: F4, F5 (the garden suite), F5a and F5b, in place of the F4 garden flat and the Compact studio.

**Airbnb and Booking.com calendars, both ways** <!-- for: tester, host -->
- Connect a stay's listing on Airbnb, Booking.com or another channel: a night sold there closes here, and a night sold here closes there. Catalogue → the stay → Airbnb, Booking.com and other channels ([Channels](manual/09-catalogue.md#channels)).
- A night with more parties than rooms, whatever sold it, shows on the stay's page and is emailed to the host once.
- How often calendars are read, and how many of the nearest nights stay off the channels, are in Settings → Booking rules.

**One calendar for every channel** <!-- for: tester, host -->
- Calendar in the menu shows every stay by night: bookings here, Airbnb, Booking.com and other channels, nights held until they are paid, dates not on sale and nights sold twice ([The calendar](manual/17-bookings.md#the-calendar)).

**Founding guests' invitations**
- System → Gift cards and codes → Founding guests makes codes for one booking each: a percent off the host's own rooms, for its first weeks, up to a number of stays. Off until you set the first night.

**Retest** <!-- for: tester -->
- [Senchi test plan: guides and creators](test-plans/guides-creators.md): A, B, C, D (new)
- [Senchi test plan: host sign-up](test-plans/host-sign-up.md): A, B (new)
- [Senchi test plan: the planner](test-plans/planner.md): AN (new), AO (new); AL (AL11 new); H (H4), R, T, U, W, Y, AM (AM1, AM5, AM9) changed
- [Senchi test plan: companies and invoices](test-plans/companies-invoices.md): H (H3, H7 changed; H8, H9 new), J8 (new; needs 82Brands to switch the setting on first)
- [Senchi test plan: weather](test-plans/weather.md): I (new: I1, I3 and I4; 82Brands sets up the groups in I0 and switches it on first)
- [Senchi test plan: partner logins](test-plans/partner-logins.md): H (new)
- [Senchi test plan: back office](test-plans/back-office.md): O, P, Q (new)
- [Senchi test plan: booking and payment](test-plans/booking-payment.md): T (T1, T6, T8 changed); A, B, J, K, O (the studio is now F5a, with new amounts)
- [Senchi test plan: guest booking](test-plans/guest-booking.md): A (changed)
- [Senchi test plan: files and trust](test-plans/files-and-trust.md): H (new)
- [Senchi test plan: motion and media](test-plans/motion-media.md): G (new)
- [Senchi test plan: near you](test-plans/near-you.md): F (new); A, D (changed)
- [Senchi test plan: groups](test-plans/groups.md): O (new)
- [Senchi test plan: in-stay ordering](test-plans/in-stay.md): A, B, C, D, E, F, G (new)
- [Senchi test plan: WhatsApp](test-plans/whatsapp.md): A (new; the rest need WhatsApp on)
- [Senchi test plan: host brand](test-plans/host-brand.md): A, B, C (new)
- [Senchi test plan: treasure trails and Look around](test-plans/trails.md): A, B, C, D, E, F, G, H (new)
- [Senchi test plan: channels](test-plans/channels.md): A, B, C, D, F (new)
- [Senchi test plan: AI agents](test-plans/ai-agents.md): A, B (changed: F2's prices)

## 0.6.0 — 20 Dec 2026 — Every rule a setting, and Help that answers

Everything since 0.5.0: the business rules are now settings with today's values as defaults (D267): weather changes, bookings' holds and quotes, partner answer windows, launch terms and Paystack's fee, companies and credit, reminders, the planner's day, shared plans' and albums' limits, the concierge's and Ask Help's limits, each in System with two-step sign-in, a reason and a history, applied to new bookings only. Help searches the whole manual, and Ask Help (off until switched on) answers "how do I…" from it. Two money fixes: a split payer's own Pay amount, and a refunded late or duplicate payment no longer lowering the balance. Every word about where Senchi is now says 90 minutes from Accra and 15 from the lake. The privacy notice is now privacy-2026-12-20-717057d2.

**Splitting a booking** <!-- for: tester -->
- On a split booking, the organiser's page no longer says "Checking your payment…" and hides **Pay** while another payer's Paystack page is open: it waits only for the organiser's own payment (#624).

**Weather changes for hosts and partners** <!-- for: tester, host, partner -->
- A weather change's payment that was refunded by itself no longer lowers the balance a guest is asked for: checkout asks for the full balance, as the booking page shows it (#655).
- When System → Weather leaves a late or second payment for a change to you, the card shows it with **Refund GH₵…** (two-step sign-in, in full, once), and you're emailed once (#651).

**System → Weather**
- The calls a weather change runs on are settings, each defaulting to how it was built: a late or second payment refunded by itself or raised for the host, groups paying in shares (off until #642), time to pay (24 hours) and the hours before the stop (2), what a swap gives back (its terms, in full, or a percentage), swaps offered (3) and next-day moves (1). Two-step sign-in, a reason and a history; a change keeps the rules it was asked under (#651, D268). Plan: weather, H new (sys-admin only).

**System → Bookings**
- The numbers every booking runs on are settings, each defaulting to today's: places held while a guest pays (15 minutes), bookings one phone or email may keep waiting on a stop (3), groups larger than 10 ask for a quote, how far ahead people can book (18 months), departures are made (120 days) and closed dates are listed (90 days), a quote request late after 24 hours and balances shown 7 days ahead. Two-step sign-in, a reason and a history; the booking terms, the Book screen and what AI assistants read say them, and a new hold time is a new version of the terms (#657, D270). Plan: booking and payment, T new (sys-admin only).

**Booking rules for hosts** <!-- for: tester, host, partner -->
- **Settings → Booking rules** (hosts): the time a partner has to answer an ask, the platform's until your owner sets your own (from 07:00 until 20:00, 4 hours in the day, otherwise by 10:00 the next morning); **Use the platform's** goes back. Partners go by the **Answer by** on each ask, and the guest's booking page says the stop's own time (#658, D271).

**System → Bookings: partner answers**
- The platform's partner answer window is a setting beside the booking rules, D8's by default; the terms quote it as the usual window, so a change is a new version of the terms. Hosts may set their own (#658, D271). The seeded occasions' question about on-request items now says "usually" and points to the booking page for the exact time; an occasion already published keeps its words until it is changed in System → Themes. Plan: back office, N new.

**Companies and credit bounds**
- System → Bookings: the bounds of what a company and a team trip can be given are settings: an allowance or team budget from GH₵1 to GH₵1,000,000, a rate card for 12 months at most, credit up to 60 days after the trip and limits from GH₵1 to GH₵1,000,000. Each can be lowered, not raised; a change applies to the next save, and the company page's hints and refusals say the numbers in force (#663, D273). Plan: companies and invoices, I new (I7 is guest).

**Launch terms, Paystack's fee and transfers**
- System → Themes: the launch cancellation terms (14 days full, 7 days half by default) are a setting, never beating partners' default terms; the terms, experience pages and Help say them, and a booking keeps the ones it was made under. System → Payments: Paystack's fee (1.95%; a change reaches each net-rate product's guest price when it is next saved) and the largest payout Pay now sends (GH₵20,000) (#659, D272). Plan: booking and payment, U new (sys-admin only).

**In Help** <!-- for: tester, host, partner -->
- Search the manual reads every section you can open, not only titles and first lines: type a question such as "how do I refund a guest" and the sections with your words come first, each with the sentence that matches (#666).
- **Ask how to do something** at the top of Help, when it's switched on for you (testers first): the manual's steps for your question, each with a link to the part of the manual it came from, or "The manual doesn't cover that yet" with search and Feedback (#666).

**Ask Help in System → Concierge**
- Ask Help's switch (`NUXT_HELP_ASK_ENABLED`), its own monthly cap (GH₵100), alert, 20 questions a person a day and who is offered it (testers on, hosts and partners off), and the last 30 days' questions, unanswered first, audited (#666, D269).
- Its settings are on the same card as System's other settings (two-step sign-in, a reason, a history), so they are changed and reviewed like every other business rule (#670, D278). Plan: Help and What's new, H new (sys-admin).

**System → Reminders**
- When reminders and alerts go, as settings with today's values as defaults: push reminders (2 days ahead, 08:00 to 20:00), split payers' last reminder (3 hours) and the organiser's Remind (once in 6 hours), partner checks running out (30 days) and caught up (3 days), an occasion's bundle email again (3 days), and the trip on the day's late pick-up (15 minutes), near the meeting place (300 metres) and end (3 hours). Two-step sign-in, a reason and a history; from the next run (#660, D274). Plan: reminders and offline, F new.

**Privacy notice** <!-- for: everyone -->
- Remind me on this phone sends a reminder "shortly before your trip", no longer "two days before", since 82Brands can set the days (#660); a surprise's guest of honour's album invite works 7 days unless 82Brands sets fewer or more, up to 30 (#662); the concierge's five conversations a day on one phone can be set up to 20 (#665; privacy-2026-12-20-717057d2).

**Reminders say their timings** <!-- for: tester, host, partner -->
- Remind me on this phone, the group's line about reminders, an organiser's Remind and the split reminder's "hours left" say the timings 82Brands sets, not fixed ones (#660).

**System → Planner**
- The rules the planner shapes a day with are settings, each defaulting to how it was built: the day's times and lengths (pick-up 07:00, 90 minutes each way, lunch from 12:00 and so on), travel estimates (130%, 60 km/h, 10 minutes), airport pick-ups (45 minutes, 4 bags a car, 8 arrivals, 40 bags) and the deck (10 cards) with each occasion's first day. Two-step sign-in, a reason and a history. A booking keeps the day it was made with (#661, D275). Plan: planner, AM new.

**System → Groups and split payment**
- Shared plans' and albums' limits are settings, with today's values as defaults: people a list names (200), a surprise's stop opens before it starts (30 minutes), photos and clips a person, an album and a photographer's set take (60, 300, 200), a clip's length (30 seconds), photo and clip sizes (10 and 40 MB) and the guest of honour's invite (7 days). An album keeps the limits of its first photo or clip (#662, D276). Plans: memories, I new; groups, N new.

**System → Concierge**
- The concierge's limits are settings beside its cap, defaulting to today's: 20 messages a conversation, 5 conversations a phone and 30 an address a day, 6 model calls a message, 500 and 1,200 characters, 500 tokens, 20 seconds, 14 days an availability look. Messages a minute stays fixed (#665, D277). Plan: concierge, G new.

**Where Senchi is** <!-- for: everyone -->
- Every word that says where Senchi is now matches the brief: a walled garden retreat on the Accra–Akosombo road, about 90 minutes from Accra and 15 minutes from the Volta lake. What AI assistants read no longer says "about two hours from Accra" or "Senchi on the Volta"; a night on the planner is "The night", not "by the Volta"; the booked page says "See you at Senchi"; the shared plan, the live day and Near you say "at Senchi, near the Volta". A test fails any of the old wording coming back. The occasion named "A stay by the Volta" keeps its name until Josh decides (#646).

**Retest** <!-- for: tester -->
- [Senchi test plan: back office](test-plans/back-office.md): N (new)
- [Senchi test plan: companies and invoices](test-plans/companies-invoices.md): I (new; I4, I5 and I7)
- [Senchi test plan: weather](test-plans/weather.md): H (new)
- [Senchi test plan: Help and What's new](test-plans/help-whats-new.md): F (new), G (new)
- [Senchi test plan: reminders and offline](test-plans/reminders-offline.md): F (new; a sys-admin sets each timing first)
- [Senchi test plan: the planner](test-plans/planner.md): B, I, Q (the night's label), AM (new; a sys-admin sets each rule first)
- [Senchi test plan: memories](test-plans/memories.md): I (new; a sys-admin sets each limit first)
- [Senchi test plan: guest booking](test-plans/guest-booking.md): F (F5 and F9 wording)
- [Senchi test plan: groups](test-plans/groups.md): G (G4 changed), N (new; a sys-admin sets each limit first)
- [Senchi test plan: concierge](test-plans/concierge.md): G (new; a sys-admin sets each limit first)

**Known gaps** <!-- for: tester, host -->
- A split booking's checkout doesn't yet leave out a refunded late or duplicate payment the way a single payer's does (#690); weather changes on bookings paid in shares stay off (#642).
- The AI concierge and Ask Help stay off until the model test with real keys, the Data Protection Commission registration and the lawyer's answer (D248 to D252, D269).
- Companies' credit terms wait for Finance (D254); the TIN rule for GRA's list waits for Finance (D257).
- The occasion "A stay by the Volta" keeps its name until Josh decides (#646).
- An affiliate's earnings paid by hand don't show as paid on the partner's Your money (#648).

## 0.5.0 — 19 Dec 2026 — Memories, companies and the trip that bends to the weather

Everything since 0.4.0: memories (the group's album, the photographer's set, a surprise's guest of honour), companies (rate cards, invoices, booking links, credit), paying together (who has paid, team budgets, split quotes), weather changes to the next day or an indoor swap, landing at Kotoka with airport pick-ups, the AI concierge (off until switched on), the nightly backup for production, and fixes. The privacy notice is now privacy-2026-12-19-000b9454.

**The AI concierge, off until switched on** <!-- for: tester -->
- When it's switched on, the planner's talk box answers anything it can't do itself with an AI helper: prices from the quote engine, a change to the plan you can undo, a link to another occasion's plan, or a person on WhatsApp. It's off on the test site until the model test has passed (#61).

**The AI concierge: switch, budget and conversations**
- System → Concierge: whether it's on and why not, this month's spend against the cap (GH₵500 to start), the cap and rates (two-step sign-in and a reason), and the last 30 days' conversations to read, each read audited (#61).
- `scripts/concierge-model-test.mjs` and Actions → Concierge model test run the blind model test (D252).
- **Privacy notice:** a new section, The AI helper in the planner: who runs the model and where, what it gets (words without contact details, and the plan on screen), 30 days kept, reads recorded; the planner paragraph says words it answers are sent (privacy-2026-12-19-000b9454).

**For guests** <!-- for: everyone -->
- **Leave this plan** now takes your comments off the plan too, with your name and number (#603, D260). The privacy notice says so (privacy-2026-12-19-000b9454).
- The trip card and the booking page show a pick-up at the time you booked, not a guessed 09:00 (#566).

**For guests and AI assistants** <!-- for: everyone -->
- The privacy notice says that an AI assistant can make a booking for you with the details you give it, that its name is kept with the booking, and that you agree to the terms and pay on our page yourself (#467). Its version changes with the words.
- One phone or email can have at most 3 bookings waiting to be paid for the same stop; a fourth is refused until one is paid or its hold runs out (#496).
- Each experience in the public API and the assistant tools now says where it is (latitude and longitude, sometimes the town's), so assistants can sort by distance (#540).

**Guests and data**
- System → Guests and data finds the shared trip plans a phone number joined, puts them in the guest's copy, and forgets their part after the trip (#515). Plan: reports and guest data, C3 and C6 changed, D new (sys-admin only).
- **Forget this guest** also destroys the photos and clips they added to their trips' albums, with their hearts, album keys and anniversary note; the search counts them under each plan (#589, D259). The privacy notice says so (privacy-2026-12-19-000b9454). Plan: reports and guest data, D1 changed, D5 and D6 new (sys-admin only).
- Guests and data also finds a surprise's guest of honour by the number organisers gave (kept only as a keyed hash): their copy has the name and words the organisers wrote for them, and after the trip **Forget** clears the surprise from its plan with their album photos (#604, D266). The privacy notice says so (privacy-2026-12-19-000b9454). Plan: reports and guest data, D7 and D8 new (sys-admin only).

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
- **The photographer's set:** a partner whose product **delivers photos to the group's album** (Catalogue) adds its photos and clips from **Trips → Photos for the group**, from the trip's first day; guests see them under **From your photographer**, can **Save the set** and **Show them in the main album**, but only the photographer can take them back (#587). The privacy notice says so (privacy-2026-12-19-000b9454).
- **The guest of honour of a surprise** can see the album: an organiser taps **Invite (name)** in the album and sends them a link that opens it once, on their phone, for 7 days (#588, D258). The privacy notice says so (privacy-2026-12-19-000b9454).
- **Privacy notice:** Memories is now open, for the people who joined by the trip's last day; each phone's key is also kept as a cookie only the album reads; hidden details are removed from photos and clips when they arrive; hearts and marks are kept; leaving the plan closes the album (privacy-2026-12-19-000b9454).

**Back office** <!-- for: host, partner -->
- Buttons and menus that showed only an icon now have names a screen reader reads out, tables that scroll sideways can be scrolled from the keyboard, links in text are underlined, and the blue role badges and coloured notices are easier to read (#471).
- The back office's ember is a shade deeper, so its pale-tinted badges and notices are easy to read on grey panels too (#595).

**Stays** <!-- for: tester, host -->
- A stay's page has **Who it suits**: the occasions, feel, price band, booked-together key and Best for that the planner reads to suggest it (#208).

**Landing at Kotoka** <!-- for: everyone -->
- Starting from Kotoka airport, your plan begins with the airport pick-up in place of the drive from Accra: give each flight number and when it lands, how many people, children's seats and big bags, and each arrival gets its own car or cars and price. **Someone else lands at another time** adds another arrival. A stop a late flight pushes into the night says so, and booking needs every flight. Your booking page shows the flights (#540).
- **Privacy notice:** for an airport pick-up, the people, children's seats and big bags on each flight are sent to price it; the flight number and landing time only when you book; drivers get them to meet the flight; flight numbers are removed with your name after 24 months (privacy-2026-12-19-000b9454).
- **Where are you starting from?** lists the places under their regions, and starts you at Kotoka if you're coming home for Homecoming. Once Diaspora homecoming opens, its plans start at the airport when you haven't chosen a place.

**Airport pick-ups** <!-- for: tester, host, partner -->
- A car transfer can be an airport pick-up (Catalogue: **Picks up from the airport**, **Big bags a car**, **Children's seats**, **Minutes after landing**). Each arrival is its own line on the booking with its flight, which staff see on the booking and the driver on Home, Trips and Today. A quote prices a pick-up as one row and shares it between its arrivals. "Test driver: Airport Cars" has a test pick-up to try.

**Retest** <!-- for: tester -->
- [Senchi test plan: AI agents](test-plans/ai-agents.md): A
- [Senchi test plan: companies and invoices](test-plans/companies-invoices.md): A to H (new)
- [Senchi test plan: concierge](test-plans/concierge.md): A to F (new)
- [Senchi test plan: gift cards and codes](test-plans/gift-cards-codes.md): I (new)
- [Senchi test plan: groups](test-plans/groups.md): E, G, K (new), L (new), M (new)
- [Senchi test plan: guest booking](test-plans/guest-booking.md): H
- [Senchi test plan: memories](test-plans/memories.md): A to G, H (new)
- [Senchi test plan: near you](test-plans/near-you.md): C, D (new), E (new)
- [Senchi test plan: partner logins](test-plans/partner-logins.md): F
- [Senchi test plan: payouts](test-plans/payouts.md): F (new)
- [Senchi test plan: the planner](test-plans/planner.md): AL (new)
- [Senchi test plan: reports and guest data](test-plans/reports-guest-data.md): A, C, D (new)
- [Senchi test plan: taxes](test-plans/taxes.md): F (new), G (new)
- [Senchi test plan: theme editing](test-plans/theme-editing.md): H
- [Senchi test plan: weather](test-plans/weather.md): D to G (new)

**Known gaps** <!-- for: tester, host -->
- The AI concierge stays off until the model test has run with real provider keys, the Data Protection Commission registration is done and the lawyer has answered (D248 to D252).
- Gift cards, taxes, withholding and payouts stay off until the accountant confirms; companies' credit terms aren't used until Finance agrees who may grant them and the limits (D254); the TIN rule for GRA's withholding return waits for Finance (D257).
- Weather changes: a group paying in shares is asked to talk to a person for now (#642); a payment that comes after a change's deadline is refunded by itself.
- Airport pick-ups: nothing yet for the drive back to the airport (#644). "Test driver: Airport Cars" is test data and comes out before launch.
- Some guest and assistant wording still says "about two hours from Accra" and "by the Volta" (#646).
- An affiliate's earnings paid by hand don't show as paid on the partner's Your money (#648).

## 0.4.0 — 19 Dec 2026 — Phase 1 starts: plan, pay and travel together

Everything since 0.3.0: shared trip plans with who's coming and paying together, surprise trips, gift cards and friends' codes, taxes shown in prices, weather-aware plans, near you from anywhere, guest help, the trip companion on the day, partner logins, licences and checks, and the 82Brands Home across every host. The public still can't book: booking opens to guests at launch.

**On the day** <!-- for: tester, host, partner -->
- **Now on the booking page:** on the trip's day, a guest's booking page leads with what's happening now, how long and who to call, from the partners' taps and with their time (never a map), then the next stops and **See the whole day**. A pick-up with no word from the driver 15 minutes after its time says so, with Call and Ask a person (#132, D204).
- **Check-in:** at a meeting place, **I'm here**, or **Tell me when I arrive** to let the phone notice within 300 m; the location never leaves the phone (#132, D206).
- **Let family follow along:** a link for family, with no sign-in: the guest's first name, the stops and times and how the day is going, nothing else. Stop it any time; it ends the day after the trip (#132, D207).
- **Partners tap on the day:** **Today** on the partner's Home: On my way (with the minutes), I've arrived, Picked up for a pick-up; Guests arrived, Boarding, Back for any other stop; Undo for 2 minutes. A pick-up shows the lead guest's first name and phone from 2 hours before to 2 hours after (#132, D205).

**Gift cards and codes** <!-- for: tester, host -->
- **Gift cards:** guests buy a card at **/gift** (an amount, who it's for, a message), pay on Paystack, and it's sent by email or text. On their booking page, **Pay with a gift card** pays what's due now, up to what's on the card; part of a deposit leaves the rest for Paystack while the places stay held. A refund of a card payment goes straight back onto the card (#62, D170).
- **Friends' codes:** after a paid booking or a trip (a setting), a guest's booking page shows their own code to share on WhatsApp. A friend gets money off a first booking; the guest gets a gift card once the friend has been (#62, D171).
- **Affiliate links:** a booking that came by an affiliate's link (`?ref=`) is theirs, can take money off, and earns them a share once the trip is done (#62, D171).

**Taxes** <!-- for: tester, host, partner -->
- **What's in a price:** when 82Brands switches a tax on, the Book sheet, the booking page and email receipts show what each total includes (VAT, NHIL, GETFund levy, tourism levy), with 82Brands' TIN on receipts. Prices don't change: taxes are inside them. Which taxes guests see is a setting (#549, D215).
- **Hosts:** a booking shows its amount before taxes and each tax; Reports has a **Taxes in it** column, Kept takes them out, and the CSV ends with `taxes_ghs`; a product's price preview shows the taxes in it (#549, D215).
- **Withholding tax:** when it's switched on, a payout shows what's due, the withholding tax and what's paid, on the payout list, the partner's Money page and the statement (#549, D216).
- Everything starts off until the accountant confirms the rates.

**Back office** <!-- for: host -->
- A product's page in Catalogue takes **Where on the map** (latitude, longitude), **Happens outdoors**, and the partner's lines for rain and wind, for weather warnings (#135, D181).
- **Settings → Profile** now saves only what it keeps: your name (2 to 80 characters) and your password. The email you sign in with is shown with how to change it (ask 82Brands). The photo picker, Username and Bio are gone (a picked photo was lost when you closed the tab, and Bio was never saved), and so is **Delete account**, which did nothing; ask 82Brands to turn an account off (#472, D175).
- Customers is now **Guests** everywhere: the menu, the page title, the shortcut (**g** then **g**) and the address (`/guests`). An old link to `/customers` still takes you there (#421).

**AI assistants** <!-- for: tester, host -->
- **Senchi as a connector:** AI assistants such as Claude add Senchi (at `/mcp`) as a connector by its address, with no key, and can list occasions, search experiences and stays, check availability, price a day, hold it for 15 minutes and give the person the booking page to agree to the terms and pay, then read its status. Same prices, gate and limits as the public API (#120, D152).

**For testers** <!-- for: tester -->
- In /lab, a test's page shows its **Steps** and **Expected** result, and each section of a round offers the plan's test data and the section's notes: no separate doc to open (#484, D158).

**Platform**
- **System → Users → Delete** now asks you to type the person's email and needs your two-step sign-in; it is refused for yourself, the last system administrator, an organisation's only owner and anyone who has sent invitations (use **Ban** for those), and each delete is in the audit log (#510, D213).
- **System → Gift cards and codes** sets every money-off rule: gift cards (sold, spent, held; freeze; refund to the buyer), referral codes, affiliates and what they're owed, offer codes, and the **Settings** with a review, a reason and a history. Everything starts off. Offer codes are now changed here; the seed file only loads a code the first time. The link window (how long a campaign link counts) is a setting too, and the privacy notice reads it (#62, D170, D171).
- **Home in 82Brands** keeps its dashboard: the same dates, period, cards, chart and table, now across every host: bookings, money collected, our margin (guest price less the partner's net rate, before Paystack's fees), payouts due to partners and money that needs attention, a chart of money collected and margin, the latest bookings of all hosts (no guest details), and links to System and each host's Home. Sys-admins only; hosts never see the margin (#524, D188).
- **System → Guests and data → Archived files:** a sys-admin with two-step sign-in can destroy an organisation's archived file for good (the stored copy is deleted and its name cleared), refused while a current check, licence, agreement or product photo still uses it (#494, D190).
- **System → Groups and split payment:** the hours a group has to pay after splitting, how close to the trip the deadline may fall, the least time to offer a split, how long a group booking is held while the organiser chooses, and the smallest share, with the rules that are never settings. Saving needs two-step sign-in and is audited (#548, D191, D193).
- **System → Test Lab → Test plans** shows the master test plan from the repository (`docs/test-plans`), area by area, searchable by number or words, with retired tests and what changed on the test site and in the last release. Plans load from the deployed files by themselves; the paste box is gone (#484, D156, D157).
- Rate limits, sign-in's included, now count a request under the address Railway saw, and take Cloudflare's guest address only from Cloudflare: a request sent straight to Railway can no longer dodge them by changing its headers (#359, D172). When Cloudflare goes in front, set `NUXT_CF_EDGE_SECRET` and the zone's header rule (production guide, step H).
- Organisation files need a private Supabase Storage bucket and its S3 keys in Railway before **Add a file** works there: `NUXT_APP_STORAGE=s3` and the `NUXT_S3_…` variables (steps in `docs/code/10-file-management.md`); until then it says storage isn't set up (#267, D165).
- **System → AI and agents:** Calls also count each tool an assistant uses through the MCP server, under the same assistants (#413).
- Reminders on guests' phones need `NUXT_PUBLIC_PUSH_KEY`, `NUXT_PUSH_PRIVATE_KEY` and `NUXT_PUSH_SUBJECT` in Railway (make the pair once: `npx web-push generate-vapid-keys`); staging pushes only to bookings whose email or phone is on the allowlist (#246, D149).
- **System → Guests and data** shows which version of the booking terms each booking agreed to, and the exact sentence and privacy-notice version each "Tell me when" sign-up ticked; a guest's copy includes them (#439, D133).
- **Guests are forgotten after 24 months by themselves:** on the 1st of each month, anyone whose last trip and sign-up were more than 24 months ago, unless they came back; System → Guests and data says how many are that old now. The privacy notice says so (#433, D134).
- **System → Themes** marks a bookable theme whose bundle has products not on sale in Catalogue, and names them; the editor warns at the top. In Catalogue, a product in a bookable occasion's bundle says so before and after **Unpublish**. The theme stays bookable: nothing changes by itself (#428, D135).

**Privacy notice** <!-- for: tester, host -->
- The privacy notice now has a **Memories** section and says how long an album is kept (#133, D208 to D211): only the people on the trip see it, the site never asks for the camera, a removed photo is deleted for good, an album is kept 13 months after the trip, nothing in it is used for marketing without written agreement, and a public link to a story has a 24-hour wait. Memories itself is not built yet; this wording is ready for it.

**Files** <!-- for: host, partner -->
- **Files** is back in the menu for owners and admins: your organisation's own private store for partners' agreements, licences, insurance and photos. Add a PDF or photo (up to 10 MB), open it, or remove it from the list (archived, not destroyed). Members, other organisations and guests can't see it (#267, D164).

**Licences and checks** <!-- for: host -->
- On a partner's page, **Licences and checks**: record their GTA licence, boat registration, life jackets, insurance, vehicle roadworthy or food hygiene certificate with the day it runs out and its document from Files; archive one recorded by mistake (#136, D166).
- A product's **Checks this needs** (Publishing panel): it can't be published, and comes off sale once one runs out (#136, D167). A water or tour product must need insurance and a licence.
- **Home** lists partner checks that ran out or run out within 30 days, with the products that need them and the booked stops after that day; the Partners tab marks them (#136, D167).
- **Emails before a check runs out:** each partner check is emailed to you twice, 30 days before it runs out and on the day, naming the partner, the check, the products that need it and the booked stops after that day (never the document or your note); once a renewal is recorded the old one stops (#518, D189).
- A partner's page no longer shows "Something went wrong" (#512).

**Guest site** <!-- for: everyone -->
- Planning an occasion now starts on its own day: a business trip on a Tuesday, a romantic weekend or a funeral weekend on a Friday, everything else on a Saturday. The day tiles say which ("This Tuesday").
- Each ticket on an occasion page shows what's checked about who runs it ("GTA-licensed", "Life jackets for all", "Tried 12 Jan"); experience and partner pages list the checks in date; boat trips and drives carry a short safety note (#136, D166). `/api/v1` is version 1.2.0 with `trust.triedOn` and `trust.checks`.

**Back office: bookings** <!-- for: host -->
- Building a quote, owners and admins can **Add a stop** from their published catalogue (on a day of the trip) and take stops off; the change is saved with the quote and shown in the history (#376).
- **Change the date** on a booking: owners and admins move a request, quote or booked day to another day. The server works out the new day's price (or keeps today's), moves the places and the balance date, and keeps what's paid; the reason is in the history (#377).
- **Email the quote** and **Email their booking** on a booking's Guest card (**Text …** for a guest with only a phone): the guest gets the details and their link again, through the outbox, and it's in the history (#378).
- **Add a note** under a booking's history: anyone in your organisation, shown with who wrote it, never to the guest; card and ID numbers are refused (#379).
- On Home's **From AI assistants** card, each number and assistant opens those bookings in **Bookings**, which now says on each row when an assistant made or sent it (#431).

**Booking and paying** <!-- for: everyone -->
- A payer who gave a Ghana mobile number gets the receipt by SMS, and by email too when they gave one (#401, D148).
- **Remind me on this phone** on the booking page: a notification two days before the trip and before a balance is due, asked for only when tapped. Android and laptops; iPhone once the app is on the Home Screen (#246, D149).
- Joining an occasion's list or saving something with no signal is kept on the phone and sent when the signal returns (#246, D150).

**The guest site** <!-- for: tester, host -->
- **Plan it together:** under the day in the planner, share the plan with a group at its own link. Friends join with a first name and phone number (a texted code for Ghana numbers), answer the open questions as quick this-or-that cards, vote on the day, comment on any stop and suggest things; organisers ask about a stop (what time, this or something else, keep or skip), settle it, add suggestions, make others organisers, and change or book the plan in the planner. Nobody sees anyone's number (#99, D160, D161).
- **Who's coming** on a shared plan: members put themselves on the list or add someone without the link by first name, tick the stops each person joins and leave a note for the organisers. The group size and each stop's headcount follow, the prices are worked out again on the server, and everyone sees their part of the price (#100, D176).
- **Paying together:** an organiser books the group's plan as saved, then pays it all or splits it, equal, by what each person joins or in amounts they choose. Each member pays their own share from the group page by mobile money or card, by a deadline (24 hours, or 12 hours before the trip); the booking is confirmed when the last share is in. Organisers can cover a share; someone who can't pay drops out and the others' shares go up. If a share is missing at the deadline, the places go and everyone who paid is refunded in full (#101, D177, D178, D179).
- **Help for guests:** **Help** in every page's footer opens `/help`: answers about cancelling, paying, getting there and what to bring: four topics, every question with its answer's first sentence, a search, and one page per answer with the answer first. Written in the manual as the guest pages, so a pull request changes them; search engines and assistants read the same words (#334, D183).
- **Near you, from anywhere:** **Where are you starting from?** on Home sorts Near you by travel time from near me (the area stays on the phone), Accra, Tema, Kotoka airport, Kumasi, Koforidua or Ho; each place has a page (`/near/accra`) in bands with **How far will you go?**. **Planning from abroad?** shows pounds, dollars or euros beside the cedis (or **Cedis only**), and the booking page says how far your clock is from Ghana time (#131, D182). Set **Where on the map** on every experience, meal, day pass and stay.
- **Weather-aware plans:** each outdoor stop on the booking page shows its forecast. When rain or wind crosses the partner's line, the guest gets one text and email, and the page suggests a drier departure that day with room (**Move to 10:00**), **Other options** and **Keep**; the partner says yes before anything moves. Off until `NUXT_WEATHER_USER_AGENT` is set (#135, D181).
- **Make it a surprise:** organisers of a shared plan name the guest of honour and send them a link of their own: a teaser ("Keep Saturday free."), what to wear and a countdown, then on the day each stop opens 30 minutes before it starts (or all at once), with the organisers' clues on the sealed ones. The group's own link shows nothing until you join, the guest of honour's number can be kept out, the booking has no trip card to forward, and partners and staff are told not to contact them, even when the plan is made a surprise after booking (#134, D180).
- **Paying by deposit:** an occasion can be set (System → Themes, Status) so a group's split is paid in two steps: each person's deposit part by the deadline, then the rest of their share by the balance date (#548, D192).
- `/llms-full.txt`, the file AI assistants read, carries each experience's and stay's **Questions** with the same answers as its page (#391).
- A "Tell me when" sign-up kept on the phone with no signal is no longer lost if the occasion's words are changed before the signal returns: it is kept with the words the guest saw (#493, D174).
- **An offline page:** a page you've never opened, with no signal, now says "No signal right now. Here's what's saved on your phone." and lists your saved plans and the pages the phone kept, each a tap away, with **Try again** (#235, D185).
- **Dates on a laptop:** tapping a date field (Stays' **Arriving on** and **Pick a date**, a stay's booking box, the planner's **When**) now opens a calendar in the site's own look under the field, with days you can't book greyed out; phones keep their own picker (#297, D186).

**Partners** <!-- for: partner, host -->
- **Moves because of the weather:** when a guest asks to move an outdoor stop to another of your departures that day, it shows on your Home with **Yes, move it** and **No, keep**, and you're told once by text and email. Nothing changes until you answer (#135, D181).
- **Partner logins:** a partner's owners and admins sign in and answer the stops they're asked to confirm. A guest who has paid shows on the partner's **Home** with the time to answer by and what they're paid; **Yes, we can** confirms it in one tap, **No, we can't** asks why and confirms first, because it cancels and refunds the guest's booking. Partners are told by SMS to their business WhatsApp number and by email, once. **Trips** lists their stops by day; **Your money** shows what they're owed, their payouts and a statement per month. They never see the guest's name, number or price (#64).
- A booking that is a **surprise** says so first on the partner's Home, in Trips, and in the text and email: "It's a SURPRISE: don't contact the person it's for. Reply only through us." The person it's for is never named (#134, D180).

**Retest**
- [Senchi test plan: trip companion](test-plans/trip-companion.md): A (new), B (new), C (new), D (new), E (new), F (new)
- [Senchi test plan: gift cards and codes](test-plans/gift-cards-codes.md): A, B, C, E, F (new)
- [Senchi test plan: groups](test-plans/groups.md): A (new), B (new), C (new), D (new), E (new), F (new), G (new), H (new), I (new), J (new)
- [Senchi test plan: taxes](test-plans/taxes.md): B, C (new)
- [Senchi test plan: the planner](test-plans/planner.md): AG (changed; AG7 to AG11 new), AK
- [Senchi test plan: guest help](test-plans/guest-help.md): A (new), B (new), C (new)
- [Senchi test plan: near you](test-plans/near-you.md): A (new), B (new), C (new)
- [Senchi test plan: weather](test-plans/weather.md): A (new), B (new), C (new)
- [Senchi test plan: Test Lab](test-plans/test-lab.md): G, J (new)
- [Senchi test plan: Help and What's new](test-plans/help-whats-new.md): C
- [Senchi test plan: AI agents](test-plans/ai-agents.md): A (new), B (new)
- [Senchi test plan: back office](test-plans/back-office.md): A, B, C, D, E, F, G (new), H (new), I (new), J (new), K (new), L (new)
- [Senchi test plan: reminders and offline](test-plans/reminders-offline.md): A, B, C, D (new), E (new)
- [Senchi test plan: search and structured data](test-plans/search-structured-data.md): C (new)
- [Senchi test plan: files and trust](test-plans/files-and-trust.md): 0 (new), A (new), B (new), C (new), D (new), E (new)
- [Senchi test plan: partner logins](test-plans/partner-logins.md): 0 (new), A (new), B (new), C (new), D (new), E (new), F (new), G (new)

**Known gaps** (issues): Paystack business activation and live keys (#30, #53), the WhatsApp number and WhatsApp messages (#29, #43), Google sign-in (#72), the brand name and domain (#21), partners' written rates (#58), the accountant (#59, and before any tax or withholding setting is switched on), the lawyer's privacy notice and terms (#107), real photos and wording (#50), the production environment (#419), organisation file storage in Railway (#267), memories (#133, waiting on the concept).

## 0.3.0 — 15 Dec 2026 — Slices 3 and 4: run the business

Everything since 0.2.0: real figures on Home, bookings and quotes, the guests list, payouts, reports and guest data, theme editing, offer codes, email and SMS receipts, alerts when something needs doing, and staging for testers. The public still can't book: booking opens to guests at launch.

**The guest site** <!-- for: tester, host -->
- A booking an AI assistant made: the booking page asks the person to tick the booking terms before Pay, then pays as usual (#358).
- **Have an offer code?** in the Book sheet: LAUNCH takes GH₵150 off a Lake day-out and GH₵250 off a Romantic weekend, for the first 20 bookings. The sheet and the booking page show the day, the code's amount off and the total. Each booking also keeps the campaign link that first brought the guest in the last 30 days, with no contact details (#384).
- The booking page's terms tick uses the same cancellation words as the Book sheet (#374).
- A mistyped address or a wrong booking link shows our "This page drifted downstream" page, not the browser's own error.

**Back office** <!-- for: host, partner -->
- **Inbox** says **Sample data**: its mail is made up until messages arrive. Home and Guests show your real figures (below).
- Your profile has the menu bar and its **?** like every other page, and **Link Google** when Google sign-in is on.
- Settings no longer has a Notifications tab: its switches saved nothing. Choosing how you're notified comes with messages.

**Back office** <!-- for: tester, host, partner -->
- **Documentation** opens this app's Help, and **Feedback** goes to the Test Lab for testers, or an email to 82Brands with the page you were on.
- The back office stays light, in Senchi's colours, even on a phone or laptop set to dark mode. The menu under your name no longer offers Theme or Appearance, which didn't work. A dark look comes later.

**Platform**
- **System → Themes → Edit:** change a theme's wording, photos, look, default bundle, add-ons, questions and status as a draft with a phone preview, then review and publish it. Contrast and wording are checked; a theme is bookable only when every bundle item is published; every version is kept. A theme published here is no longer changed by the seed file (#124, D120–D123).
- **System → AI and agents:** by month, the guests AI assistants send to the site, the calls they make to the public API, and the bookings they make or send, with booked value. Counts only (#122).
- SMS receipts need `NUXT_SMS_PROVIDER`, `NUXT_SMS_API_KEY` and `NUXT_SMS_SENDER_ID` in Railway; staging texts only numbers on the allowlist, written +233… (#44, D102).
- Offer codes: the launch code (LAUNCH: GH₵150 off a Lake day-out, GH₵250 off a Romantic weekend, first 20 bookings) comes off the quote and the booking, and every booking keeps where the guest came from (link and ad tags, never personal data). The guest screens add the code box and read the links (#384) (#275, D100).
- **Pay now** on Payouts: a sys-admin with two-step sign-in pays a partner by Paystack transfer and approves it with Paystack's code, after registering the partner's mobile money once (the number stays with Paystack). Only when `NUXT_PAYOUTS_ENABLED=true`; it stays off in production for now (#46, D124).
- **System → Guests and data:** find what we hold for a phone number or email, download the guest's copy, or forget them: their name, phone and email are cleared and the bookings and payments kept. Copy and forget need two-step sign-in; forgetting waits until their trips are over (#47, #348, D125).
- An offer code can have a minimum spend per occasion: below it, the quote and the booking go ahead without the code and say the minimum. LAUNCH has none until Finance sets one (#445, D126).

**Booking and paying** <!-- for: everyone -->
- A receipt by email after each payment and each refund: what was paid or refunded, the reference, what's left to pay and by when, and a link to the booking. Staging sends only to the team's addresses until messages go live (#41).
- A payer who gave only a Ghana mobile number gets the receipt by SMS instead (#44, D102).
- Every experience and stay page ends with **Questions**, answered from the page's own facts, and search engines and AI assistants get the same answers. Pages also tell search engines where they sit on the site, what a price is for and how to reach a person (#50).

**Back office: bookings** <!-- for: host -->
- **Home** shows real figures for the dates you pick: bookings, guests, money collected and money that needs attention, a chart of money collected, and the latest bookings. Under them, **Needs doing** lists what needs action: stops waiting on a partner, quote requests, quotes out, balances due this week, guests at checkout, and today's and tomorrow's trips. Anything overdue turns red.
- **From AI assistants** on Home: in the dates you pick, the bookings AI assistants such as Claude and ChatGPT made for people through the public API, and the ones from guests their links sent, with how many are booked and their value (#409).
- **Bookings** finds a booking by code, name, phone or email, by status, and upcoming or past.
- **Guests** (was Customers, with sample data) lists everyone who has booked, from your bookings: how to reach them, their bookings, money paid and booked, and their next and last trip; **Bookings** on a line opens theirs (#383).
- When something on Home turns red (a quote request waiting a day, a quote at its last day, an overdue balance), 82Brands gets one email about it within a minute or two, until WhatsApp alerts arrive (#397).
- A booking's page shows its stops, the guest's contact, money and history. Owners and admins can save a quote (a changed price needs a reason), send it on WhatsApp, record a partner's yes or no, and cancel with the refund the terms allow (a full refund needs a reason). Saying no to a partner, like cancelling, needs two-step sign-in and asks first. Members read without these.
- **Payouts** (in the menu) shows what each partner is owed: stops delivered, and their share of a guest's late cancellation. The list builds itself every Monday morning, or now with **Build the list now**. Owners and admins mark a payout paid with its mobile-money reference (two-step sign-in), and anyone can download a partner's monthly statement as PDF or CSV, with no guest details (#46).
- **Reports** (in the menu): monthly totals by occasion (bookings, guests, takings, refunds, the Paystack fee estimate, what partners are owed and paid, and what was kept), with a CSV for Money OS. Counts and cedis only (#47).

**Retest**
- [Senchi test plan: search and structured data](https://claude.ai/artifact/Gx4RLr5NVoXK6YTAT1dsR7): A, B
- [Senchi test plan: back office](https://claude.ai/artifact/5Qq3vYXEiLxAtA4emxHtTV): A, B, C, D, E, F, G (new)
- [Senchi test plan: booking and payment](https://claude.ai/artifact/SBa8uQCeyreyMpAawW3ZGU): Q (new), S (new)

**Known gaps** (issues): Paystack business activation and live keys (#30, #53), the WhatsApp number and WhatsApp messages (#29, #43), Google sign-in (#72), the brand name and domain (#21), partners' written rates (#58), the accountant (#59), the lawyer's privacy notice and terms (#107), real photos and wording (#50), the production environment (#419).

## 0.2.0 — 6 Dec 2026 — Slices 1 to 3: plan, book and pay

Everything since 0.1.0: the guest site and planner, booking and paying on the test site, the catalogue, the Test Lab, Help and What's new. The public can't book yet: the Book button opens to guests when booking opens.

**Retest**
- [Senchi test plan: Help and What's new](https://claude.ai/artifact/8HUhUgTsDW3aQ8kr497dCS): B, C, D, E
- [Senchi test plan: guest booking](https://claude.ai/artifact/8u27MXdtmsRn3THDupqN4d): E, F, G, H, J
- [Senchi test plan: Test Lab](https://claude.ai/artifact/LkFJeihTZfY27cEav3zPDB): B, E, G, H, I
- [Senchi test plan: motion and media](https://claude.ai/artifact/KZvEKmmsG6Kxe1zcmfePbV): A, B, C, D

**The guest site** <!-- for: everyone -->
- Occasions on the home page, each with its own page showing the day as tickets; Tell me and Ask a person on WhatsApp on every guest page.
- The planner: keep or skip ideas, the day against the sky, shape it by tapping, dragging or talking, or build your own from a mood. Totals come from the quote engine, with what's paid when.
- Stays that fit the group and its nights, each with its own page; saved lists with hearts; take a plan with you (share, calendar, directions); prices in pounds, dollars and euros.
- The guest app installs on a phone and keeps a plan with no signal.
- Booking terms (a draft until the lawyer's text) and the privacy notice.
- Each occasion moves its own way: lively for birthdays and graduations, easy for the lake and romantic trips, crisp for team days and business trips, still for the funeral weekend. Tapping an occasion's postcard grows it into its page, and the booking page plays the occasion's moment once when a booking is confirmed (#113).
- Occasion pages show a photo behind their name (stock photos for now), drifting slowly; **See it move** plays a short clip when an occasion has one.
- **Data and motion** at the foot of every guest page: Light on data, Less motion and Buzz when I tap, for that phone.

**Booking and paying** <!-- for: everyone -->
- Book a day: contact details and terms, a 15-minute hold, then the deposit on Paystack by mobile money or card. Staff can try it on the test site; guests get the Book button when booking opens.
- The booking page by its signed link, to pay what's due; a trip card to share with the group.
- Stops on request wait for the partner's answer; groups above 10 get a quote, paid from the booking page.

**For hosts** <!-- for: host -->
- Catalogue: products with prices, photos and schedules, each product's own cancellation terms, partners' records, and 30 days of saves on each product.

**For testers** <!-- for: tester -->
- The Test Lab at /lab: your rounds and sections, reporting each test with your phone, network, speed and screenshots, and your pay for each month.
- Your own pages in Help: running a round, reporting a failure with evidence, and your pay.

**Everyone with an account** <!-- for: tester, host, partner -->
- Two-step sign-in with an authenticator app (Settings → Security; at /lab for testers).
- A busy moment no longer signs you out: if the site can't check your sign-in, the page says try again instead of sending you to sign in, and an office sharing one connection is never refused the check (#126, D94).
- **Help**: the manual pages for what you do, with search; press **?** at the top of a page for its section (#332). **What's new**: these notes (#333).

**Platform**
- System → Payments: notices processed by a job, late payments, refunds per payment, a nightly check against Paystack, and money that needs Josh listed and emailed.
- Cancel a booking for a guest (System → Payments, card 6): preview the refund, then cancel. The guest's terms apply stop by stop, with each stop's own terms kept from when it was booked, and the refund comes back from the newest payment first; a full refund for when a partner or the weather stops the day (#323, D84).
- Assistants can book for a person through the public API: a quote, a booking held for 15 minutes, and the booking page link the person opens to agree to the terms and pay. Not offered to assistants until the booking page has the terms tick (#358) (#119, D85).
- System → Test Lab: testers, plans from CSV, rounds and coverage, review and the monthly pay list. System → Suggestions tunes the stay points.
- The feature map (`docs/feature-map.md`, #331, D90); Help served from `docs/manual` by role (D91, D92); What's new from these notes (D93).
- Decisions since 0.1.0 are in `docs/decisions.md` (D29 onward).

**Known gaps** (issues): Paystack business activation (#30), the WhatsApp number (#29), Google sign-in (#72), the email sending domain and receipts (#40, #41), the terms tick for bookings an assistant made (#358), the launch code and booking source (#275), partners' written rates and agreements (#58).

## 0.1.0 — 29 Nov 2026 — Slice 0 foundation

The first tagged release: everything built since the repository started (28 Nov).

**Platform**
- Nuxt 4 / Nuxt UI 4 / Better-Auth 1.7 / Drizzle on Railway (EU) and Supabase (London); production smoke test on every pull request.
- Platform, hosts and partners as organisations: join history, partner → host requests, System → Organisations (D24, D25).
- One login per person; menus and tab titles follow the organisation on screen; invitation-only sign-up with a switch for self sign-up; Google sign-in when configured.

**Payments**
- Paystack hosted checkout (mobile money and card), server-side verification, dual-signature webhooks, refunds.
- Partner payouts (Paystack, Flutterwave, PawaPay adapters; off by default) with OTP approval.
- System → Payments test console; the test run in `paystack-test-guide.md` passed on staging (checkout, webhooks, refund, payout with OTP).

**Security (D27)**
- Admin data routes locked to sys-admins with a table allow-list; System pages refused by the server; organisation context follows the URL; security headers; debug routes removed.

**Back office**
- Audit log as a sortable table with details; every System page scrolls; UI sweep script.

**Ways of working**
- Decisions D1 to D28; GitHub Issues with a milestone per slice (D26); git flow with micro commits and merge commits (D28); user manual and code docs (`docs/README.md`); `learnings.md`.

**Known gaps** (issues): authenticator-app codes for admins (#48), content security policy (#51), starter demo pages (#49), lint configuration (#85), cookie notice (#86).
