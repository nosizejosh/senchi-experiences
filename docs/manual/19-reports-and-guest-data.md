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
| Takings | Payments Paystack confirmed that month |
| Refunds | Refunds Paystack paid out that month |
| Paystack fees (est.) | 1.95% of takings: an estimate until Paystack's settlement statement |
| Partners owed | What partners are owed for that month's trips and late cancellations (on a payout: see [18 Payouts](18-payouts.md)) |
| Kept | Takings less refunds, the fee estimate and partners owed (red when below zero) |
| Partners paid | Payouts paid that month |

Each figure is dated the way the money moved, so a booking made in March for an April trip counts its takings in March and its partner cost in April.

## Guests and data (82Brands) <!-- for: sys-admin -->

System → **Guests and data**, when a guest asks what we hold about them or asks to be forgotten (Data Protection Commission). Type the phone number or email they booked or signed up with and tap **Find**. The number or email never goes into the address bar or the browser's history.

It lists:

- **Bookings:** each booking that carries the number or email, either as the organiser's contact or as a payer on someone else's booking (shown as such). It gives the status and when they agreed to the terms. A booking still to come is marked.
- **Interest sign-ups and consent:** each occasion they asked to hear about, when they agreed to be contacted, and whether they also agreed to offers.

**Download their copy** saves a JSON file of everything we hold: each booking with its stops, payers, payments, refunds and receipts, and each sign-up with its consent. It needs two-step sign-in. Send the file to the guest yourself. It tells them that Paystack keeps its own payment record and that partners kept their details for at most 30 days.

**Forget this guest** needs two-step sign-in and typing FORGET, and can't be undone.

- **What it clears:** on their own bookings, the name (it becomes "Forgotten guest"), phone, email and the quote note. On someone else's booking, only their own payer details. On their sign-ups, name, phone and email.
- **What stays, as the law requires:** the bookings, payments, refunds, partner payouts and the counts, without the guest's details. The audit log records the booking codes and the fields cleared, never the contact.
- **When it can't run:** while a booking is still to come (forget them after the trip, or once it is cancelled), and when what matches has changed since the search.
