---
title: "Companies: rate cards and invoices"
order: 31
audience: [host]
---

# 31 Companies: rate cards and invoices

Who this is for: a host's owners, admins and members. The rules are decisions D223 and D224 (#63), D253 for team trips (#614), D254 for credit (#583), D255 for emailing invoices (#584) and D256 for company booking links (#585).

Companies that book team days get two things: **a rate card**, the prices agreed with them for up to a year by default, and **invoices** in their name, with their TIN and purchase-order number. Everyone in the host can see them; owners and admins change them.

## Companies

**Companies** in the menu lists each company, its TIN, the rate card in force today, how many bookings it has, and how many of its invoices are in force (not void). **Add a company** asks for:

- **Registered name**, as their invoices should name it.
- **Address** and **TIN** (P0012345678 or C0012345678), for the invoice.
- **Billing email**: who you send invoices to. It's for staff only and never printed on an invoice.
- **Notes for staff**: the HR contact, their purchase-order rules.
- **Team allowance per person** (optional): what the company pays for each person on a team trip, from GH₵1 to GH₵1,000,000 (the field's hint says the bounds in force, System → Bookings). When you link a team trip that has no budget yet, its budget becomes this; the organisers can change it for that trip.

Open a company to change its details or mark it **inactive**: an inactive company keeps its bookings and invoices but can't be named on a new booking.

## Rate cards

A rate card holds a price for each product the company agreed, per the product's own unit (a person, a group, a car or a night), with prices **including taxes**, like every price.

- **Add a card**: the first and last day (a year at most: from 1 January, to 31 December; 82Brands can make the longest shorter, or up to two years, in System → Bookings), a note of what was agreed and with whom, then a price for each product.
- **One card at a time:** a card can't overlap the company's other cards. Agree next year's prices as a new card starting the day after.
- **Lowest:** under each product's price is the least it can be sold for without losing money once the partner, Paystack's fee and today's taxes are paid. A price below it, even by pesewas, isn't saved, and the message says the lowest for each. A partner's product with no rate in the catalogue yet shows no lowest: enter its rate to get one.
- Draft products can be on a card (a team day's stops are often priced only by quote); unpublished ones can't.
- A product priced per car or per room night needs its seats a car or room set in the catalogue for the card to start its quote; without them you type that stop's price.
- **Change** a card at any time. Quotes already sent keep their prices.
- **Say why.** A new card, a new price, a product added or taken off, or new days asks for a few words on why, and needs your two-step sign-in on (**Settings → Security**). A new note doesn't.
- **Price history**, under the cards, shows each change: when, who, why, and what it was before. So does a change of what a product is priced by (a person instead of a group), made in the Catalogue: the card's amount stays, and is now for that. If someone else changed the card while you had it open, yours isn't saved: reload the page and look again. The same if someone changed what a product on it is priced by meanwhile (#1003).

## A booking for a company

On a booking, the **Company** card says who it's for.

1. **Name one** and choose the company. While the booking is a request or quote, the quote starts each stop at the company's card price for the group; a price you change needs a reason, as always.
2. Send the quote as usual. The company pays through the booking's link: the deposit, then the balance, unless it has credit terms (see **Credit** below).
3. **Issue the invoice**, with their purchase-order number if they gave one. It gets the next number, like INV-2027-0001. Tap the number to download the PDF, or **Email it** (below).

The company can't change while an invoice is in force: void it first.

## Invoices

An invoice names 82Brands and its TIN, the company with its address, TIN and PO number, the booking's code, occasion and date, each stop and its amount, the total with each tax in it, and the deposit and balance with its date. It never names the guest.

- **Paid, part paid, unpaid:** read from what the booking has received, each time you look.
- **The booking changed** (a new quote, a new date, a new PO): **Issue it again**. The new invoice takes the next number and the old one becomes **void**, naming the new one. If nothing changed, it says the one in force already does.
- **Void it** with a reason: it's kept, marked VOID, and its number is never used again.
- **Email it** (owners and admins): sends the invoice in force to the company's **billing email**, with the PDF attached and the pay link while money is left. The window shows the address first. Until messages are live on a site, only the team's addresses get mail: anything else is **Held in the outbox**, and the card says so. An invoice can be emailed once every 10 minutes; the card shows when it was last emailed, and the history says **Invoice emailed** with the result, never the address. A company with no billing email: add one on its page first.
- The guest's booking page offers the invoice in force as a PDF, so whoever pays can download it from the booking's link.
- Owners' and admins' downloads carry the booking's pay link while money is left to pay; a member's copy doesn't.
- If the booking is cancelled or refunded, its invoice shows **Booking ended**: it says nothing more is due and has no pay link. Void it if the company needs that on record.
- The company's page lists its latest 100 invoices, and its latest 100 **Trips**: each booking named for it, its total and what the company paid towards it, less refunds (one still on its way counts).

## Team trips

A team trip is a shared plan whose organiser set a **team budget**: the company pays up to an allowance for each person, and each person pays anything over it (D219). Guests type the company's name; only you can link the trip to the company's record, so no guest can charge a company's account.

1. When the team's booking comes in (a team day-out comes as a request), open it and **Name one** on the **Company** card. The plan, the split, the company's receipt and the invoice now use the record's name. The organisers can still change the allowance, not the name. If the plan had no budget and the company has a **Team allowance per person**, the plan's budget becomes it, and a message says so.
2. Quote it as usual: the company's rate card starts the quote. A stop that is for only some of the team starts at the price for those.
3. The group splits it by the budget. **Don't issue an invoice before they split**: an invoice for the whole trip stops the split, and the organisers are told to ask you to void it.
4. After the split, **Issue the invoice**. It bills **the company's share** only: its allowances and, apart, what's beyond them (the organiser's own choices, places not named yet). Each tax in it is in proportion to the booking's. Team members' own extras are never on it. The Company card marks it "The company's share of the team trip".
5. Paid, part paid or unpaid counts only the company's own payments: the organiser's **Pay my share**, or the invoice's pay link, which pays the company's share.
6. If an organiser covers or drops someone's share later, the company's share changes: **Issue it again** so the invoice matches.

Team bookings made before 19 December 2026 with a typed company name stay as they are.


## Credit

Some companies pay only against an invoice, after the trip, by bank transfer. **Credit** lets them. 82Brands carries the risk (partners are paid before the company pays), so only a **sys-admin with two-step sign-in** grants it and records the money.

- **Set terms** (sys-admins, the company's **Credit** card): the **net days** after the trip's last day (1 to 60 by default) and a **credit limit** (GH₵1 to GH₵1,000,000 by default; both bounds are System → Bookings', and the fields' hints say the ones in force), the most the company may owe at once. The card then shows what it owes now and the credit left; money on its way back to the company counts as owed again, here and on the invoice, its pay link, the reminders and the company's Trips. Every refund on credit is owed again: a booking already **Paid** goes back to confirmed until the company pays it, and is Paid again if the refund fails. So a refund never lowers what the company owes. Until it pays, the host's payout for its own stops waits, and so does what an affiliate or referrer earns on the trip. The company's two reminders go once each: if they went already, email it the invoice yourself. **No credit** takes the terms off; bookings already on credit keep theirs. Agree the terms with Finance first. The pay link in an invoice emailed before the booking is on credit ends 60 days after the trip: on longer terms, email it again once it's confirmed on credit.
- **Confirm on credit** (owners and admins, with two-step sign-in): on a quote (or a booking waiting for payment) named for the company, with nothing paid, not split, once its **invoice is issued**. The Company card shows the terms and the credit left; tap **Confirm on credit**, tick that the company has agreed, and confirm. The places are taken, the booking is **Booked**, and the whole amount is due by the trip's last day plus the net days. If something stops it, the card says why: no invoice yet, more than the credit left, the company has a booking overdue, someone paid already.
- **The invoice** then says "On credit: due in full by <day>", and its pay link asks for everything left.
- **Record a bank transfer** (sys-admins, only once you've seen it in 82Brands' account): on the booking's Company card, the amount, the day it reached the account and the bank's reference, and tick that you've seen it. It can't be more than is left, and one entry is at most GH₵1,000,000: record a larger transfer in parts, with the same reference. When transfers and card payments together make the total, the booking is paid.
- **Reverse** a transfer recorded by mistake, with a reason: it's kept, crossed out, and no longer counts; a booking it had paid goes back to Booked.
- **Orders in the flat:** guests on a stay on credit can order from the card in their flat, and it goes on the company's bill: up to GH₵1,000 a stay by default (Settings → Booking rules), and never past the company's credit left. The morning after they leave, the invoice is replaced once by one that lists the orders. It isn't emailed by itself: send it from the Company card. If something the company had already paid for comes off, or a weather change makes the stay cheaper after they paid, the Company card says how much to pay back by bank, and you record it there.
- **Overdue:** the due day is the booking's balance day, so **Today** lists it, and the late alerts tell you when it passes. The company's page and the Company card say **Overdue**, and the company gets no more credit until it's paid.
- **Reminders to the company** go by themselves while money is left: its invoice again, to its billing email, 7 days before the due day and the day after it by default, once each (82Brands sets the days in System → Reminders). One put on credit later than that still gets its first, up to the day before the due day. The Company card says when each went. If one couldn't go, the card says why (no billing email, no invoice in force, or an invoice that no longer says the booking's total); put it right and it goes within the hour (from 08:00 by default), while it's still due: the first until the day before the due day, the second until 3 days late by default. Until messages are live, they're held in the outbox.
- **Cancelling** a booking on credit shows what its cancellation terms keep. What happens next is 82Brands' choice in System → Bookings:
  - **By hand** (the default): the trip's invoice ends, and Finance invoices the charge and pays any bank transfer back outside the app. Then a sys-admin records each on the booking's Company card, **Received from the company** or **Paid back to the company**, with the bank's day and reference, so the monthly totals are right. The app doesn't say how much: it only refuses more than the trip cost, or more than the company has in by bank.
    - **Partners and the host:** as you record what the company paid, the tick **Put the partners' and host's shares on the payout list** says they are paid from there, and shows how much. Untick it if they have been paid by hand. If the money was in before the cancellation, use the button **Put the shares on the payout list**. If the charge comes in parts, the tick is off from the second one: list the shares once. You can take them off until they are paid. Record all of the charge before you pay a host: its share is worked out from what is in, and a part that comes later is then paid by hand.
  - **Invoiced by the app:** a new invoice for the **cancellation charge** replaces the trip's, due by the company's net days from today. Email it as any invoice. The company pays it by its link or by bank transfer, it counts as credit owed until then, and the booking stays cancelled. Card and mobile money payments above the charge go back by themselves. If the company's bank transfers come to more than the charge, the Company card says how much **to pay back by bank**, and System → Payments lists it: a sys-admin sends it from 82Brands' account, then records the day and the bank's reference.
  - **Full refund** charges nothing either way.

## A company's booking link

A company's own people (an HR booker, a team lead) can book for the company without you: they use the company's **booking link**. Nobody signs in.

- **Make a booking link** (owners and admins, on the company's page, **Booking link** card). The link appears **once**: copy it and send it to the company, because it isn't kept and can't be shown again. It works until the last day of the rate card in force, or for as long as a card can run (a year by default) if there's none. **Make a new link** ends the old one; **End the link** stops it at once. An inactive company's link stops working.
- **What they see:** the link opens a page saying "Booking for <company>". From there they plan as anyone does, and the planner says "Booking for <company>". Stops on the company's rate card that day are at the card's prices, in the total and in the lists they choose from, marked "(your company's price)"; other stops are at the usual prices. Offer codes don't come off on top.
- **The booking** is in the company's name, at those prices, and shows on the company's **Trips**. The person who booked is its contact and pays the deposit and balance as usual, unless you confirm it on credit (**Credit** above). A team day-out still comes to you as a request, and its quote starts at the card's prices.
- **If the weather changes the day** and the guest picks the next day, one more night or an indoor swap, the stops on the rate card stay at the company's agreed prices. A stop not on the card is at the usual price. This is the same for any booking named for the company, unless an offer code took money off it.
- Anyone with the link can book at the company's prices, so send it only to the company, and end it if it gets passed around.
