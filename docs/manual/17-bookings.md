---
title: "Bookings: Home, finding a booking, quotes and cancelling"
order: 17
audience: [host]
---

# 17 Bookings: Home, finding a booking, quotes and cancelling

**Who:** everyone in a host organisation (Senchi Retreat) can read bookings and see the guest's name, phone and email. Only owners and admins can quote, answer for a partner, cancel, copy the guest's link or WhatsApp the guest; anything that refunds a guest also needs two-step sign-in (Settings → Security). Members see the same pages without those buttons. Sys-admins can do everything.

Back office → **Home** and **Bookings** (#45, D104).

Guests' phone numbers and emails are for contacting them about their booking. Don't copy them anywhere else; they never go into the logs.

## Home's figures

Pick the dates at the top (the last 14 days to start) and, for a longer stretch, days, weeks or months. Each card compares with the same number of days just before; no badge means there was nothing to compare with.

- **Bookings:** bookings made in those dates. Places let go at checkout aren't counted.
- **Guests:** the people on those bookings.
- **Money collected:** payments confirmed in those dates, and companies' bank transfers by the day they reached the account: the same money as Takings in Reports. Refunds aren't taken off.
- **Money needs attention:** payment problems 82Brands is sorting out on your bookings (red when there are any).
- **The chart:** money collected per day, week or month, adding up to the card.
- **From AI assistants:** bookings made in those dates that AI assistants brought (D130). *Made by assistants* are bookings an assistant such as Claude or ChatGPT made through the site's public API for a person, who agrees to the terms and pays on the booking page. *Sent by assistants* are bookings from guests who followed an assistant's link to the site. Each shows how many, how many are booked (paid at least the deposit and not cancelled) and what the booked ones are worth, then the assistants that brought the most. Holds that ran out unpaid aren't counted. Dates with none show "No bookings from AI assistants in these dates". Tap a number, or an assistant's name, to see those bookings in **Bookings** (#431).
- **Latest bookings:** the newest ten made in those dates, with the guest's name but no phone or email. Tap a code to open it.

### 82Brands' Home <!-- for: sys-admin -->

In the 82Brands organisation, Home has the same dates, period, cards, chart and table, but for **every host together**. Only sys-admins see it; anyone else in 82Brands sees a note, and no host can see these figures (D188).

- **Bookings** and **Money collected:** as on a host's Home, across all hosts.
- **Our margin:** what 82Brands keeps on partner stops: the guest's price less the partner's net rate, less any offer code's amount off (that comes out of our margin, not the partner's), before Paystack's fees. A booking counts from the day its first money came in, by Paystack or by bank, in full, even if only the deposit is paid so far. Cancelled and refunded bookings keep none. A code on a stay of the host's own can leave a booking below zero. Once 82Brands charges hosts ([18 Payouts](18-payouts.md)), it also counts the **commission** on their own stops, by the stop's day once it is on a payout, and each **subscription**, on the last day of the month it is for; the card then says how much of each. It is an estimate until the settlement statement. Hosts never see it.
- **Payouts due:** what partners and hosts are owed and haven't been paid yet (owed, sending, waiting for the code, or failed), with how many payouts.
- **Money needs attention:** payment problems still open, on any host (red when there are any). Tap it to open System → Payments.
- **The chart:** money collected and our margin per day, week or month.
- **Latest bookings, all hosts:** the newest ten made in those dates: code, host, day, status and amount. No guest names or contact details. Tap a code to open the booking in its host, or the host's name to open its Home.
- Buttons under the cards go to System → Organisations, Payments and Test Lab, and to each host's Home.

### Visits and API calls on Home <!-- for: sys-admin -->

Sys-admins also get **Visits and API calls** on the From AI assistants card. It opens System → [AI and agents](22-ai-and-agents.md): visits and API calls are counted for the whole platform, not per host (D113).

## Home: what needs doing

Under the cards, **Needs doing** lists what needs action, in six boxes. Each row opens the booking. Anything overdue is **red** and counted at the top. The lists look again every minute; the refresh button does it now.

- **Waiting on a partner:** a stop the guest paid for that the partner hasn't confirmed, with the time left to answer. Partners have 4 hours between 07:00 and 20:00; anything asked later waits until 10:00 the next morning (D8), unless you set your own in [Booking rules](#booking-rules), or a partner has [its own time](09-catalogue.md#time-to-answer). When the time runs out, the site treats it as a no by itself; answer before then (see [Partner answers](#partner-answers)).
- **Waiting on WhatsApp:** guests whose chat needs a person; tap to answer in the Inbox. Shown only while someone waits, once WhatsApp is on ([35 WhatsApp](35-whatsapp.md)).
- **Quote requests:** groups of more than 10 and team days out, waiting for you to price them. Red after 24 hours. Both are the platform's numbers unless your owner sets your own in [Booking rules](#booking-rules).
- **Quotes out:** quotes saved but not paid. Red on the last day to pay; after it, "past its last day" until the site lets it go.
- **Balances coming due:** booked with a deposit, with the balance due in the next 7 days (or as many as your [Booking rules](#booking-rules) say). Red once the due date has passed.
- **Paying now:** guests at Paystack checkout, with the minutes before their places are let go.
- **Today and tomorrow:** trips that are booked for today or tomorrow.

When guests in your flats have ordered something, **Orders from the flats** sits above the six: what they paid for, red when nobody has seen it in time, and **Send it back** for something you couldn't do ([37 In-stay ordering](37-in-stay-ordering.md)).

When a quote request, quote or balance turns red, 82Brands is emailed once, within a minute or two: the booking code, what is late and when it was due, with a link to the booking (D129). The email goes to the same addresses as money that needs attention, and never names the guest. A partner who doesn't answer in time is emailed by the partner deadline itself, when the stop is cancelled. WhatsApp alerts to you replace it later (#43); until then, a look at Home morning and evening still helps.

## Finding a booking

**Bookings** lists upcoming bookings, soonest first, 25 to a page.
- **Search** by booking code, the guest's name, part of their email, or their phone number as they'd type it (024…, +233…).
- **Status** narrows to one stage, or **Still open** for everything not yet done, cancelled, refunded or let go.
- **When:** upcoming (the default), past, or all.

Status and dates stay in the address, so a link to the list can be shared. The search words don't: they may be a guest's name, phone or email, which shouldn't sit in browser history. The browser tab keeps them until it's closed, so Back finds your search again.

Each row shows the date, guests, status, the total and what's been paid so far, and, when an AI assistant brought the booking, **made by** or **sent by** and the assistant's name.

### Bookings from AI assistants

Opening Bookings from Home's **From AI assistants** card shows only the bookings that number counts: made by assistants or sent by them (or by one assistant, if you tapped its name), made in Home's dates, for any trip date. The filter shows above the list; **Show all bookings** clears it. The list and the card count the same way, so their numbers agree. The name an agent gave itself is never shown.

## One booking

- **Stops:** each stop, who supplies it, its price and its state. An airport pick-up has a line for each arrival, with its flight, landing time, people, children's seats and big bags (#540); a drop-off has one for each flight home, at the time its car leaves (#644).
- **Guest:** name, phone (tap to call) and email. Owners and admins also get:
  - **WhatsApp the guest**, which opens WhatsApp with a message and their booking link ready to send;
  - **Copy their link**, for email. The link opens the guest's own booking page. Send it only to the guest.
- **Money:** total, paid, refunds, left to pay (a dash once the booking has ended), and each payment with its refunds. A paid booking has nothing left to pay, even if you gave some money back as a goodwill: that is never asked for again, here, on Today, in their messages or when they pay. One that 82Brands made **for a cheaper day** comes off the price when you change the date to one, so it is asked for if the trip later costs more. On a stay a company pays for on credit, any refund is owed again.
- **History:** every step, newest first by day, with who did it and when: booked, paid, the partner's answer, messages, refunds. The buttons above it show one kind at a time. A partner's answer shows the partner, not the person. **What it belongs to**, under a line, has the payment, Paystack's notice, the job and the request behind it: send those to 82Brands when something looks wrong.

## Quotes

A quote request (status **Wants a quote**) shows **Build the quote**.
1. Enter each stop's price in cedis. An airport pick-up with several arrivals is one row ("(2 flights)"): its price is shared between them by their cars. A stop you've already priced starts at your last price; one with a catalogue price starts at that price for the group; group-priced stops start empty. Use 0 for a stop that's included.
2. If you change a price from where it started, say why in the box that appears under it ("the boat operator raised the group rate"). It's kept in the booking's history with the old and new price.
3. Set **Pay by**. It's a week from today unless the trip comes sooner, and never later than the trip.
4. Add a **Note for the guest** if you like, for example "Bus leaves at 07:00".
5. Check the total, the deposit and the balance underneath, then tap **Save the quote**.

Saving sends nothing: the guest sees the quote from their link. Tap **Send the quote on WhatsApp** (or **Copy their link** for email). The message says what to pay: the deposit, or the whole amount when the trip is too close for a balance. While the quote is unpaid you can change it and **Save changes**; the guest's link shows the new prices.

A request whose day has passed can't be priced: the page says so. Change the date, or cancel it.

### Adding or taking off a stop

**Places:** a quote holds none until it is paid. Then its people are on their departures and its rooms are booked, even if that makes more than the day's places: your price was your yes. A public hunt is different: a quote that no longer fits is refunded in full. A stop with several start times that day takes none, so keep places for the group yourself by lowering that day's in Catalogue.

Before you save, you can change which stops the quote has:

1. Tap **Add a stop**, pick one of your published stops and, on a trip of more than a day, its day. It joins the list marked **New**, with its catalogue price shown as a guide. Enter its price: a new stop needs no reason.
2. Tap the bin beside a stop to take it off. It's crossed out and **Comes off when saved**; tap the arrow to keep it after all. At least one stop must stay: to drop the whole day, cancel the booking.
3. Save as usual. The stops change only when the quote is saved, together with the prices, and each change is in the history (**Stop added**, **Stop taken off**).

Only published stops in your own catalogue can be added. The guest's link stays the same and shows the new stops. The group size stays as the guest asked: to change it, ask the guest to plan again.

A quote a group has split between its members (#534, D222) can't be priced again, have stops added or taken off, or move to another day: each share was worked out from it, and some may be paid. To change it, cancel it (each payer gets their part back by the booking's terms) and ask the group to book again.

## Changing the date

Owners and admins can move a request, a quote or a booked day (paid in part or in full) to another day:

1. On the booking, tap **Change the date** and pick the new first day. Every stop keeps its day of the trip.
2. Read what the server works out: the new total, what's paid (it stays paid), what's left and by when, and each stop's new date.
   - If you priced the booking (a quote), its prices stay.
   - If the guest booked at catalogue prices, the new day is priced from the catalogue (a peak weekend may cost more). Tick **Keep today's price** to keep it as it is.
   - A stop that's only for some of the group, such as a second flat or a car for two, is priced for those people. On an older booking, or one whose flats you changed when quoting, it is counted for everyone: if the box says it now takes more, tick **Keep today's price**.
   - If a car, a group or a room takes fewer people than when it was booked, it says how many it takes now, such as "now takes 2 cars, not 1 car". The new number is booked and priced; agree it with whoever runs it. With the price kept, the old number stays booked.
   - A partner's stay is paid for the rooms and nights it has on the new day: moved from weekdays to a weekend, the partner gets its weekend rate. The box says what the partner is paid now and what it was. With the price kept, the partner's pay stays too.
   - If a group pays the booking in shares, the box says whose share changes and by how much. A dearer day is paid by the organiser who booked, or by everyone by their share if your booking rules say so (Settings → Booking rules, **Group size and Today**). A cheaper day comes off what is still to pay; what 82Brands refunded to one of them for it comes off that person's share first. Each of them pays on the group's page. Tell them yourself: the app only reminds whoever still owes shortly before the balance date (by default 7 days and 1 day; System → Reminders).
   - If the trip has [the organiser's reward](04-platform-switches.md#the-organisers-reward) and the new day's price has no room for it, the box says so. With the reward already given, it says how much 82Brands would be short once everyone is paid. With it only promised, it says nobody will get one, and the plan then tells the group. Tick that you've read it to move the booking, keep today's price, or pick another day.
   - What the guest ordered in the flat moves with the stay, by the same number of days and at the price paid. Under **Not offered on the new days** the box lists what will be cancelled and refunded, with the amount. The refund goes at once if you have two-step sign-in on; otherwise an owner or admin who has sends it from Today.
3. Say why the day changes. On a booked day with partner stops, tick that you agreed the new day with every partner first.
4. Tap **Move to …**. The places move to the new day, the stops' dates and the balance date follow, and **Date changed** is in the history with your reason.

Then tell the guest: **WhatsApp the guest**, **Email their booking**, or **Copy their link**. Their booking page already shows the new day.

It refuses:
- a booking the guest is paying right now (wait for the payment or its hold to run out), or one waiting on a partner's answer;
- a new day where a stop is closed or full, or has room for the old number of cars but not the new one: nothing changes;
- a stay whose guest is paying for an order right now, or that has had one served or on its way;
- a new day that doesn't run a stop at its time (the 10:00 cruise). It is never moved to another time by itself: pick another day, or cancel and book again;
- a new day that costs less than the guest has paid: keep the price, ask 82Brands to refund the difference first (**for a cheaper day**, [3 Refund](03-payments-console.md#3-refund)), or cancel with the refund the terms allow.

Nothing is charged or refunded when you move a booking. Cancelling later counts its refund from the new day.

## Sending the quote or the booking again

On the booking's **Guest** card, owners and admins can send the guest their details again:
- **Email the quote** while a quote waits to be paid: the stops and prices, the total, what to pay by when, your note and their link.
- **Email their booking** once it's booked: the day, the stops, what's paid and what's left, and their link. Use it after **Change the date**, too.

If the guest gave only a phone number, the button says **Text …** and sends a short SMS instead.

The page asks first, showing where it goes. Until messages go live, the outbox holds anything not addressed to the team: the page says **Held by the outbox**. Each send is in the history (**Sent to the guest**, with how and the result). Sending the same thing twice within two minutes is refused.

## Notes

Anyone in your organisation can add a note under a booking's **History**: what the organiser asked for on the phone, what the driver should know. Type it in **Add a note** and tap **Add note**. It shows in the history as **Note**, with your name and the time.

- What a guest told the planner they'd like, with children and a cot, is there from the start as a note: "From the guest's plan: Travelling with 2 children; A cot, please". It has no name beside it, because the guest wrote it. It's a request, not a promise: tell them if you can't.
- Guests never see notes, and partners don't either.
- Don't write card numbers or Ghana Card, passport or other ID numbers. The page refuses the ones it recognises and says why, but it can't catch every way of writing them, so leave them out yourself. Phone numbers are fine.
- Notes can't be edited or removed. To correct one, add another.
- If a guest asks to be forgotten, the words of the notes on their bookings are cleared.

## Partner answers

A stop the partner must confirm shows **Partner said yes** and **Partner said no** while it waits. Partners with a login answer it themselves ([23 Partners](23-partners.md)); for one without, tap the one the partner told you.
- **Yes** confirms that stop. Once every stop is confirmed, so is the booking.
- **No** cancels the whole booking and refunds the guest in full. A box shows the refund and asks you to confirm. Ring the guest first: they may rather swap the stop, and only a new plan can do that.

Answering **No** refunds the guest, so it needs two-step sign-in, as cancelling does (Settings → Security).

### Weather moves

When the forecast for an outdoor stop crosses the partner's lines, the guest may ask to move it to another departure the same day ([08 The weather](08-guest-site.md#the-weather)). The stop then says "Because of the weather the guest asks to move this to 10:00". A partner with a login answers on their Home. For a partner without one, or a stop you run yourself, you're emailed once: call the partner, then tap **Yes, move it to 10:00** or **No, keep 14:00**. Yes moves the places at once (if that departure has filled up, you'll be told); nothing changes until a yes. Either way the guest is told by text and email. It must be answered before the day; on the day the stop still shows the ask, without the buttons: change the stop with the guest.

### Weather changes

The guest may also ask, before the stop's day, to move it to the next day (on a trip's last day with one more night at the stay) or to swap it for one of your indoor stops ([08 The weather](08-guest-site.md#the-weather)). A **Weather changes** card under Stops shows what was asked, the price difference, and each supplier who must say yes with their answer. A swap says how many it is for ("for 4 people", "for 1 group (4 people)"). A group in two flats gets the night at both, so both must say yes. If the moved stop, or one more night, now takes another number of cars, groups or rooms than was booked, it says that too ("now 2 cars (1 car booked)"): agree it with the partner. A partner with a login answers on their Home; for one without, or your own room or stop, you're emailed once: call them, then tap **Yes** or **No** on their row. One no ends it. On the last yes the places are held: with more to pay the card says **Held: the guest pays** and the time they have; it's **Done** once the payment is in, or **Ended** if it wasn't paid in time (the places go back, nothing is charged). A change that costs less applies at once; what the terms give back shows as "to send back", and you're emailed. **Send GH₵…** sends it to how the guest paid; it needs two-step sign-in and can't be undone. While a change waits, **Change the date** waits too. Members see the card without the buttons. When System → Weather leaves a late or second payment for a change to you (D268), the card shows "GH₵… paid (reference) bought nothing" with **Refund GH₵…**: it goes back in full to how the guest paid, needs two-step sign-in and can't be undone; you're emailed once when one waits. **It may have gone** means Paystack didn't answer clearly: don't send it again, 82Brands is checking.

## The calendar

**Calendar** shows every stay by night, four weeks at a time, whoever sold it (#145). It reads the same records that decide what a guest can book, so it is never behind them.

- **A bar** is one party for its nights. Bookings here show the guest's name and open the booking; Airbnb's, Booking.com's and another channel's show the channel and open the stay's page. Rest on a bar for the dates.
- **Dashed** is held and not paid: for the minutes a guest has at checkout, or until a split payment's deadline.
- **Grey** nights aren't on sale here: closed, outside the stay's schedule, or the stay isn't published. Dates closed by hand on Airbnb show as a white bar while they close here too. **↕** means a room sharing the space is sold, so this one can't be (F5 and its studios).
- **Two parties on one night** get a row each. In a stay with one room that is a night sold twice: within minutes both are outlined in red and the night is listed at the top. Move or call one of them, then press **Dealt with**.
- Booking.com doesn't say whether a night is a booking or a date closed by hand, so its bars mean either.
- The line under the calendar says when the channels were last read. One that can't be read is named at the top.

The arrows move four weeks; the date box goes to any day. A booking made on a channel is managed there: its guest, price and payment aren't here. A quote you have sent isn't shown until it is paid, because it holds nothing.

For **a group paying in shares** (only when System → Weather offers it, #642), the card says how many parts are in while the group pays. Parts go back by themselves if the change doesn't happen: there's nothing for you to refund. When a cheaper change owes money back, one tap on **Send** gives each payer their own.

## Booking rules

**Settings → Booking rules** (hosts only, #658, D271) holds the rules you choose for your own bookings. Until you save your own you follow the platform's, set by 82Brands in System → Bookings; the card says which, and shows the platform's value under each field. Everyone in your team can read them; only your owner can change them, with two-step sign-in and a reason. **Use the platform's** goes back. Each change is in the history with who and why.

| Rule | Platform's (by default) | Range |
| --- | --- | --- |
| Groups larger than this ask for a quote (#674) | 10 | 2 to 100 |
| A quote request shows as late on Today after | 24 hours | 1 to 168 hours |
| Balances show on Today this long before they fall due | 7 days | 1 to 30 days |
| When you move a booking a group pays in shares to a dearer day, what is more is paid by (#965) | The organiser who booked | The organiser, or everyone still paying, by their share |
| Partners answer from | 07:00 | 05:00 to 12:00 |
| …until | 20:00 | 16:00 to 23:00 |
| Time to answer an ask made in the day | 4 hours | 1 to 12 hours |
| Otherwise, answered by this hour the next morning | 10:00 | 07:00 to 14:00 |
| Days and start times are changed by (#745) | The partner, and the host is told | The partner; or the host, and partners ask |

**Group size:** a group above it can't book straight away: the planner says **Ask to book**, the Book screen says your number and why, and the request waits in **Quote requests** for your price. A change applies to bookings from then on, within 15 seconds; requests and bookings already made stay as they are. Today follows its two windows at once. A change of date follows the rule of the day you make it.

**Partner answers:** an ask gets its time when the guest pays, so a change applies to asks from then on; earlier ones keep theirs. The guest's booking page shows each stop's own time, and the partner's Home shows **Answer by**. One partner can have [its own time to answer](09-catalogue.md#time-to-answer) in place of yours.

**Partners' days and times:** by default a partner changes the days and start times of what it supplies, live at once, and you're emailed ([34 Days and times](34-your-experiences.md#days-and-times)). Choose **The host; partners ask** to keep that to yourself. Partners can close a date either way.

### People around

Whether your own guests are offered People around (#935): **Yes** by default, though nobody sees it while 82Brands has it off. **No** takes it from your guests at once, those who turned it on too. We don't tell you which guests use it ([40 People around](40-people-around.md)).

### Your Google review link

After a guest rates their trip, their booking page can offer them your page on Google (#1098). Put your link here: in your Google Business Profile press **Ask for reviews** and copy it. Only Google's own addresses are taken, and only the owner can change it, with two-step sign-in and a reason. With no link, guests are never offered one. 82Brands decides whether it is on, and from how many stars. The guest writes on Google themselves; we send Google nothing about them.

### Channel calendars

The same page has the rules for calendars shared with Airbnb, Booking.com and other channels ([Channels](09-catalogue.md#channels), #65). They apply from the next read.

| Rule | Platform's (by default) | Range |
| --- | --- | --- |
| Read each channel's calendar every | 15 minutes | 5 to 180, in fives |
| Read it again before a booking when older than | 5 minutes | 1 to 60 |
| Nights kept off the channels, from tonight | 1 (tonight) | 0 to 7 |
| Tell us when a calendar can't be read for | 6 hours | 1 to 72 |
| Tell us when a channel stops reading ours for | 24 hours | 6 to 168 |

## Cancelling

**Cancel the booking** asks why:
- **The guest asked to cancel:** the booking's own terms decide what's refunded, by how close the day is. You see the refund and what's kept before you confirm. The refund also has whatever you already owed the guest, for an order you couldn't do or a cheaper weather change: the box says how much, and the terms keep none of it. If you refunded a weather change without its own button, ask 82Brands first.
- **Full refund:** everything paid goes back, for example when a partner or the weather stops the day. This sets the terms aside, so say why in the box; it's kept in the booking's history.

A ticket for a public hunt that moved to its second day gets everything back whichever you choose, until the box's date.

The refund goes back to the card or mobile money it came from. If the amount changed while the box was open, the box shows the new amount and asks again. If you're told **it may have gone**, Paystack didn't answer clearly: don't send it again, 82Brands looks in Paystack first. Cancelling needs two-step sign-in. It can't be undone.

## Not here yet

- changing the number of guests on a booking: the guest plans again.

Partner payouts and monthly statements: [18 Payouts](18-payouts.md). Guest data and reports are #47.
