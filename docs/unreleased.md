# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections testers should run again: one line per plan naming its file, `- [Senchi test plan: payouts](test-plans/payouts.md): A, F (new)`, and only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections (D159).
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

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
- The privacy notice now says that planning through a company's booking link keeps the link on the phone and sends it with prices and bookings (privacy-2026-12-24-4b57e4fa).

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
- **Privacy notice:** a new section on treasure trails and looking around (privacy-2026-12-24-4b57e4fa).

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

**Sold out, before you try** <!-- for: everyone -->
- A departure that has sold out says so in the planner and on its own page, before anyone tries to book it. The planner puts the stop on one with room (#734, D332).

**One car for two flights** <!-- for: tester, host, partner -->
- When flights on an airport pick-up land close together, the planner offers **Share the cars** and says who waits, and for how long. The price is for the cars they need together (#737, D333).
- Drivers: a flight that shares cars says so on its card. The first card has the cars and your pay.

**How was it?** <!-- for: tester, host -->
- After a trip, the booking page asks **How was it?**: stars for each stop, and a few words. A product's page shows its rating once 5 bookings have rated it, never with a name (#742, D334).
- Hosts: **Catalogue → Ratings** has guests' words to read before they show (D335).
- The privacy notice has a section on rating your trip, and says landing times are sent when flights share cars.

**System → Planner and Bookings** <!-- for: sys-admin -->
- **Flights that can share cars land within** (60 minutes) is in the airport pick-ups card. System → Bookings has **Ratings from guests**: how many before a page shows them (5), how long a guest can rate (30 days), and how many guests' words show (6).
- The API is 1.5.0: `fullTimes` and `soldOut` on quotes and availability.

**Retest** <!-- for: tester -->
- [Senchi test plan: guides and creators](test-plans/guides-creators.md): A, B, C, D (new)
- [Senchi test plan: host sign-up](test-plans/host-sign-up.md): A, B (new)
- [Senchi test plan: the planner](test-plans/planner.md): AN (new), AO (new), AP (new), AQ (new); AL (AL11 new); H (H4), R, T, U, W, Y, AM (AM1, AM5, AM9) changed
- [Senchi test plan: companies and invoices](test-plans/companies-invoices.md): H (H3, H7 changed; H8, H9 new), J8 (new; needs 82Brands to switch the setting on first)
- [Senchi test plan: weather](test-plans/weather.md): I (new: I1, I3 and I4; 82Brands sets up the groups in I0 and switches it on first)
- [Senchi test plan: partner logins](test-plans/partner-logins.md): H (new)
- [Senchi test plan: back office](test-plans/back-office.md): O, P, Q (new)
- [Senchi test plan: booking and payment](test-plans/booking-payment.md): T (T1, T6, T8 changed); A, B, J, K, O (the studio is now F5a, with new amounts)
- [Senchi test plan: guest booking](test-plans/guest-booking.md): A (changed), L (new)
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
