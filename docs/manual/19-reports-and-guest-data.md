---
title: "Reports and guest data: monthly totals, a guest's copy, forgetting a guest"
order: 19
audience: [host]
---

# 19 Reports and guest data

**Who:** everyone in a host organisation can read the monthly totals and download them. Finding, copying or forgetting a guest's data is for 82Brands' sys-admins only, in System → Guests and data.

## Monthly totals

Back office → **Reports** (#47, D125). Pick the months (up to 24) to see, for each month, a total for all occasions and then a row per occasion. **CSV** downloads the same rows for Money OS. Finance copies them into `hub/experiences`. It is counts and cedis only: no names, phone numbers or emails.

| Column | What it counts |
| --- | --- |
| Bookings, Guests | Bookings made that month that took a payment, and their guests |
| Takings | Payments Paystack confirmed that month, and companies' bank transfers by the day they reached the account |
| Of it, by bank transfer | The part of takings that came by bank ([a company on credit](31-companies-and-invoices.md)). In the CSV, `by_bank_transfer_ghs` comes after `affiliates_paid_ghs` |
| Of it, by gift card | The part of takings paid with gift cards, bought earlier ([25 Gift cards and codes](25-gift-cards-and-codes.md)). In the CSV, `by_gift_card_ghs` is the last column |
| Refunds | Refunds Paystack paid out that month, and bank transfers paid back by the day they were sent |
| Paystack fees (est.) | Paystack's fee (1.95%, System → Payments) on takings less bank transfers and gift cards: an estimate until Paystack's settlement statement. Its fee on a gift card was taken when the card was sold: 82Brands has that in the cards' own monthly totals, and Finance adds the two for the whole fee |
| Taxes in it | Each payment's or transfer's share of its booking's taxes (VAT, NHIL, GETFund, tourism levy), less refunds' share. 0 while the taxes are off ([30 Taxes](30-taxes.md)). In the CSV, `taxes_ghs` comes after `partners_paid_ghs` |
| Partners owed (on payouts) | What partners are owed for that month's trips and late cancellations once they are on a payout ([18 Payouts](18-payouts.md)). A month's last days join on the Monday after it, so copy a month into Money OS after that Monday |
| Affiliates owed | What affiliates earned on trips that fell that month, whether or not it is on a payout yet ([25 Gift cards and codes](25-gift-cards-and-codes.md)). Their earnings exist once the trip is completed. In the CSV, `affiliates_owed_ghs` comes after `taxes_ghs` |
| Host owed | What 82Brands owes the host for its own stops on a payout, by the stop's day ([18 Paying a host](18-payouts.md#paying-a-host)). 0 while payouts are switched off. In the CSV, `host_owed_ghs` comes after `by_bank_transfer_ghs` |
| Kept | Takings less refunds, the fee estimate, partners owed, affiliates owed, host owed and taxes, plus the subscription (red when below zero) |
| Partners paid | Payouts paid that month |
| Affiliates paid | Affiliates' earnings paid that month, by the day their payout was paid (or the day they were marked paid by hand). In the CSV, `affiliates_paid_ghs` comes after `affiliates_owed_ghs` |
| Host paid | The host's own stops on payouts paid that month. In the CSV, `host_paid_ghs` comes after `host_owed_ghs` |
| Commission | 82Brands' share of the host's own stops that month, already off Host owed. 0 unless 82Brands charges one. In the CSV, `commission_ghs` comes after `host_paid_ghs` |
| Subscription | What 82Brands charged the host for that month, less anything written off since (copy the month again after one), on the All occasions row only. In the CSV, `subscription_ghs` comes after `commission_ghs` |

Each figure is dated the way the money moved, so a booking made in March for an April trip counts its takings in March and its partner and affiliate cost in April. Kept is that cash view, not a margin per trip. A bank transfer counts on the bank's day, not the day someone recorded it, so record a month's transfers, and reverse any that were wrong, before copying that month into Money OS. When Finance settles a cancelled booking on credit by hand (the setting's default, [31 Companies](31-companies-and-invoices.md)), record what Finance paid back and any charge the company paid by bank on the booking's Company card, and both are in these totals. The partners' and the host's shares of that charge count once they are on the payout list: tick them as you record the transfer (#801, #921). If you pay them by hand instead, take them off Kept yourself.

### Plan it with your group

Under the totals: how often booked guests tapped **Plan it with your group** on their booking page, by month and occasion, for the months you picked (#320). Use it to see which occasions bring groups. Only the number is kept: not whose booking it was, and not whether they went on to send it. Tapping twice within a few seconds counts once. It isn't in the CSV.

## Guests and data (82Brands) <!-- for: sys-admin -->

System → **Guests and data**, when a guest asks what we hold about them or asks to be forgotten (Data Protection Commission). Type the phone number or email they booked or signed up with and tap **Find**. The number or email never goes into the address bar or the browser's history.

It lists:

- **Bookings:** each booking that carries the number or email, either as the organiser's contact or as a payer on someone else's booking. Their own bookings show their contact, when they agreed to the terms and which version of the terms that was (like `terms-2026-12-20-4a6668a8`: the date the words changed and their fingerprint; "version not recorded" for bookings made before versions were kept). On someone else's booking only their own payer details and payments are theirs, so the organiser's are not shown. A booking still to come, or with a refund on its way, is marked.
- **Also used:** other phone numbers and emails on their own bookings and sign-ups. Search each too: a booking or sign-up that carries only that one is found only by it.
- **Shared trip plans** (#515): each plan they joined with that phone number (members give no email): the occasion, its date, the first name they used, whether they are an organiser, when they joined and how many comments they left, and whether its trip is still to come. Never the plan's link or the other members.
- **On each of their own bookings:** when they agreed to the terms, and what they said to the box for offers, with the day (#1331). Nothing is shown where they weren't asked. The exact words are in their copy.
- **Interest sign-ups and consent:** each occasion they asked to hear about, when they agreed to be contacted, and whether they also agreed to offers. Under each, the exact sentence they ticked (and the offers sentence if they ticked that) and the version of the privacy notice it went with (like `privacy-2026-12-15-3c0accd7`). Sign-ups from before versions were kept say "Words not recorded".
- **A scout's business** (#1139): when a scout wrote this number down for a business, its name, when it was found and until when it is kept. It is in their copy. Forgetting a guest doesn't delete it: clear it in System → Scouts ([43 Scouts](43-scouts.md#how-long-a-business-is-kept)).

**Download their copy** saves a JSON file of everything we hold: each booking with its stops, what they said in How was it? (stars and words), what they turned on, wrote and reported in People around (#935, #982, never who else was there, nor that somebody reported them), payers, payments, refunds and receipts, each sign-up with its consent, each shared plan with their first name, their place on the list, their comments, what they asked the host for and their team in its hunt (#934), each surprise organisers made for them by their number (the first name and words the organisers gave, never the friends),  and each group trip's album their number opened (the trip, how many items they added, the day it is deleted and on how many phones the anniversary note waits; never a photo or push address: the guest saves photos from the album with **Save all**, #133). Albums are found by number only while the group keeps it, 60 days (by default) after the trip. Their WhatsApp chat is in it too (its last 60 messages, until 30 days after they last wrote), from a hidden number as well once WhatsApp has told us whose it is (#1393). It needs two-step sign-in. Send the file to the guest yourself. It tells them that Paystack keeps its own payment record and that partners kept their details for at most 30 days.

With the setting in **Trip days** → Settings on ([82 When something goes wrong](82-trip-days.md#when-something-goes-wrong)), their copy also has each incident on the trips they booked: the kind, the day, the stop, and what was typed about it (the messages to them, notes, why a refund was asked for, how it ended), never who typed it. A note may name a driver or a partner's person, so read the file before sending it. Forgetting them then clears those words at once; the kind, the day and whose doing it was stay.

**Forget this guest** needs two-step sign-in and typing FORGET, and can't be undone.

### Archived files

Below, **Archived files** is how a partner's or host's request to have their documents erased is carried out: it is done here by hand, and nothing erases files automatically. Removing a file from an organisation's Files page only archives it; nothing is lost. Type the organisation's address (like `dodi-world`) and tap **Show archived files**. Each file shows what still points at it. A file a current partner check, a licence, insurance or safety document, a signed agreement or a product photo uses can't be destroyed: archive or replace that first. **Destroy** needs two-step sign-in and typing DESTROY. It deletes the stored copy for good and clears the file's name; a check that used it then says the document was destroyed. It can't be undone, and the audit log keeps the file's id but not its name.

- **What it clears:** on their own bookings, the name (it becomes "Forgotten guest"), phone, email, the quote note, what they said about offers (#1331), the words of staff notes (#379) and the words of their ratings (the stars stay, with no name). Their old booking link then takes no new rating. Others who paid a share keep their own details. On someone else's booking, only their own payer details. On their sign-ups, name, phone and email. In shared trip plans, they become "Guest" with no number and their phone's key stops working, their comments are emptied, the wishes they wrote for the host are taken out (#868), and their place on the list becomes "Guest" with no note (the stops they skip stay, so the plan's prices don't change); the other members keep theirs. A surprise for them (the organisers gave their number, which we keep only as a keyed hash, #604, D266) is cleared from its plan as when the organisers turn it off: the first name, what their link said, what to wear, the clues, the link and the hash. The photos and clips they added to their trips' albums are destroyed for good, for everyone in the group, with their hearts, their phones' album keys and their anniversary note (#589, D259); the search shows how many under each plan, and the dialog says so. Their WhatsApp chat is deleted, with what the AI helper kept of it, and so is one they wrote with their number hidden once WhatsApp has told us whose it is (#1393); a STOP stays. Afterwards it lists the other numbers and emails they used: search and forget each.
- **What stays, as the law requires:** the bookings, payments, refunds, partner payouts and the counts, without the guest's details. System → Activity says it on each of their bookings, never the contact details.
- **When it can't run:** while a booking is still to come (until its last night or stop has passed) or has a refund on its way, while a shared plan they're in is still to come (before the trip they can tap **Leave this plan** themselves, which removes their name, number, comments and wishes at once, D260), while a surprise for them is still to come (forget them after the trip, or the organisers turn the surprise off), and when what matches has changed since the search.
- Reasons typed on a booking, for a price change or a full refund, are forgotten with its guest. Any other reason stays: never write a guest's name in one.

**After 24 months by default, by itself.** On the 1st of each month the site forgets, the same way, every guest whose last trip and last "Tell me when" sign-up were longer ago than the months they were given under. A guest is everything that shares a phone number or an email: their bookings, shares they paid on other people's bookings, and their sign-ups. One who booked, paid a share or signed up again since, under any of those numbers or emails, is kept, and so is anyone with a trip still to come or a refund pending or failed. The line under this page's heading says the date it counts from and how many guests are that old now. Each guest forgotten this way has its own line in System → Activity, **Guest forgotten**, by the site, because of retention. The 24 months are a proposal, waiting for the accountant to confirm them for tax records.

### How long data is kept

The last card on the page (#664, D282). A change needs two-step sign-in and a reason, and is in the history and System → Activity.

| Setting | Default | Range |
| --- | --- | --- |
| Guests' names, phones and emails, after their last trip or sign-up | 24 months | 12 to 36 months |
| A group's album, after the trip | 13 months | 13 to 24 months |
| A shared plan's names, numbers, comments and wishes for the host, after the trip | 60 days | 30 to 180 days |
| A booking's link and trip card work after the trip (for a company on credit, the link works that long after the due day) | 60 days | 30 to 180 days |
| A booking's link works for at least | 14 days | 7 to 60 days |
| The AI helper's conversations, after the last message (one from WhatsApp goes with its chat there, after 30 days at the latest) | 30 days | 7 to 60 days |
| A tester's screenshot not sent with a report | 2 days | 1 to 14 days |
| A tester's screenshots, after the report is reviewed | 60 days | 30 to 180 days |
| A business a scout found, after the last visit or change ([43 Scouts](43-scouts.md#how-long-a-business-is-kept)) | 12 months | 3 to 24 months |
| A business that said no to a scout, after the last visit or change | 6 months | 1 to 12 months |

- **What was given before a change keeps its period.** A booking made under 24 months keeps its 24, whether you shorten or lengthen it; bookings, sign-ups, plans, conversations and screenshots from then on follow the new one. So a shorter period frees nothing at once.
- **The privacy notice changes with it.** It says these numbers (all but testers' screenshots), so saving publishes a new version of it. Ask the lawyer first if the period gets longer.
- What is removed can't be brought back.
