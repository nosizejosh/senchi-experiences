---
title: "Bookings: Today, finding a booking, quotes and cancelling"
order: 17
audience: [host]
---

# 17 Bookings: Today, finding a booking, quotes and cancelling

**Who:** everyone in a host organisation (Senchi Retreat) can read bookings and see the guest's name, phone and email. Only owners and admins can quote, answer for a partner, cancel, copy the guest's link or WhatsApp the guest. Members see the same pages without those buttons. Sys-admins can do everything.

Back office → **Today** and **Bookings** (#45, D104).

Guests' phone numbers and emails are for contacting them about their booking. Don't copy them anywhere else; they never go into the logs.

## Today

What needs doing, in six lists. Each row opens the booking. Anything overdue is **red** and counted in **Late** at the top. The page refreshes itself every minute; **Refresh** does it now.

- **Waiting on a partner:** a stop the guest paid for that the partner hasn't confirmed, with the time left to answer. Partners have 4 hours between 07:00 and 20:00; anything asked later waits until 10:00 the next morning (D8). When the time runs out, the site treats it as a no by itself; answer before then (see [Partner answers](#partner-answers)).
- **Quote requests:** groups of more than 10 and team days out, waiting for you to price them. Red after 24 hours.
- **Quotes out:** quotes sent but not paid. Red on the last day to pay.
- **Balances due this week:** booked with a deposit, with the balance due in the next 7 days. Red once the due date has passed.
- **Paying now:** guests at Paystack checkout, with the minutes before their places are let go.
- **Today and tomorrow:** trips that are booked for today or tomorrow.

WhatsApp alerts for these lists come later (#43). For now, check Today.

## Finding a booking

**Bookings** lists upcoming bookings, soonest first, 25 to a page.
- **Search** by booking code, the guest's name, part of their email, or their phone number as they'd type it (024…, +233…).
- **Status** narrows to one stage, or **Still open** for everything not yet done, cancelled, refunded or let go.
- **When:** upcoming (the default), past, or all.

Each row shows the date, guests, status, the total and what's been paid so far.

## One booking

- **Stops:** each stop, who supplies it, its price and its state.
- **Guest:** name, phone (tap to call) and email. Owners and admins also get:
  - **WhatsApp the guest**, which opens WhatsApp with a message and their booking link ready to send;
  - **Copy their link**, for email. The link opens the guest's own booking page. Send it only to the guest.
- **Money:** total, paid, refunds, left to pay, and each payment with its refunds.
- **History:** every step, with who did it and when.

## Quotes

A quote request (status **Wants a quote**) shows **Send the quote**.
1. Enter each stop's price in cedis. A stop you've already priced starts at your last price; otherwise it starts at its catalogue price for the group.
2. Set **Pay by**. It's a week from today unless the trip comes sooner, and never later than the trip.
3. Add a **Note for the guest** if you like, for example "Bus leaves at 07:00".
4. Check the total, the deposit and the balance underneath, then tap **Send the quote**.

To send it, tap **Send the quote on WhatsApp**. While the quote is unpaid you can change it with **Update the quote**; the guest's link shows the new prices.

The quote prices the stops the guest asked for. To add or remove a stop, ask the guest to change their plan and send it again (#376).

## Partner answers

A stop the partner must confirm shows **Partner said yes** and **Partner said no** while it waits. Tap the one the partner told you.
- **Yes** confirms that stop. Once every stop is confirmed, so is the booking.
- **No** cancels the whole booking and refunds the guest in full. A box shows the refund and asks you to confirm. Ring the guest first: they may rather swap the stop, and only a new plan can do that.

A sys-admin answering **No** for a partner needs two-step sign-in (see [05 Security](05-security.md)).

## Cancelling

**Cancel the booking** asks why:
- **The guest asked to cancel:** the booking's own terms decide what's refunded, by how close the day is. You see the refund and what's kept before you confirm.
- **Full refund:** everything paid goes back, for example when a partner or the weather stops the day.

The refund goes back to the card or mobile money it came from. If the amount changed while the box was open, the box shows the new amount and asks again. Cancelling needs two-step sign-in. It can't be undone.

## Not here yet

These are planned but not built yet:
- changing dates (#377);
- resending messages (#378);
- notes on a booking (#379).

Partner payouts and monthly statements are #46. Guest data and reports are #47.
