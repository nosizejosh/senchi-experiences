---
title: Payments console (System → Payments)
order: 3
audience: [sys-admin]
---

# Payments console (System → Payments)

For sys-admins, at `/admin/82brands/system/payments`. It runs Paystack with whatever key is set on the server: with a test key (`sk_test_…`) no real money moves. Guests never see this page; their checkout comes in slice 3.

Checkout, refunds and payouts need **two-step sign-in** on your account (Settings → Security, D61); until then the page shows a yellow notice and those buttons are refused. Reading results and events works without it.

The step-by-step test run is in [`../paystack-test-guide.md`](../paystack-test-guide.md). This page explains each card.

## 1. Pay with a test checkout

Enter an amount in cedis and the receipt email → **Open Paystack checkout**. Paystack's page opens; pay with a test card or the MTN test number. Paystack sends you back here. Each checkout gets a new reference, `TEST-…-1`.

## 2. Payment result

Shown after you come back from Paystack: the reference, status (success, failed, abandoned), amount, channel (mobile money or card) and paid-at time. **The server asks Paystack for this; the browser never decides a payment succeeded** (a rule for the whole app).

## 3. Refund

- **Full refund:** use **Refund** on the payment's row in card 5; nothing to type.
- **Partial refund:** the reference box fills in with your latest payment. Enter an amount of GH₵1 or more and click **Refund**. Paystack sends nothing smaller, so less is refused.
- References are exact: letters, numbers and dashes only. Never type the example text.

**What it is for** (#1062, D395) matters only if the trip later costs more:

- **A goodwill:** never asked for again.
- **For a cheaper day:** a booking can't move to a day that costs less than the guest has paid, so refund the difference first with this picked, then change the date. The refund then comes off the price, and is asked for again if the trip later moves to a dearer day.

System → Bookings, **Refunds**, says which one it starts on. **Refund** on a row in card 5 uses the one picked in card 3.

A booking's payment (reference `SNCH-…-1`) can't be refunded for more than is left of it after earlier refunds, and the refund is recorded on the booking (D70). Card 3 shows the refund ID and status (usually `pending`). Paystack confirms later with a `refund.processed` (or `refund.failed`) event in card 5.

**"No clear answer"** means Paystack didn't reply, even when the site asked it for the refund by our own reference, so it may have gone (D318, D368). Don't send it again: look for it in Paystack by the payment's reference. The site refuses another refund of that payment until you mark its item resolved in card 8. If Paystack doesn't have it, refund it in Paystack. The site keeps asking once an hour and closes the item by itself if Paystack has the refund.

**Refunds under GH₵1** (#981, D390). When a cancellation or a weather change owes a guest less than GH₵1, the site sends GH₵1, and nobody is asked for the difference. If less than GH₵1 of the payment is left, it can't go at all: card 8 lists it. Pay the guest by mobile money, then mark it resolved. [System → Bookings](04-platform-switches.md#bookings-and-holds) can leave every small one for a person instead.

## 4. Pay a partner (mobile money)

Refused unless the server variable `NUXT_PAYOUTS_ENABLED=true` (switch it off again after testing).

1. Partner name, network (MTN, Telecel, AirtelTigo), mobile money number, amount → **Send payout**.
2. Card 4 shows the payout reference (`snch_po_…`), the provider and a status:
   - `pending` or `success`: Paystack is sending it; watch card 5 for `transfer.success`.
   - **`otp`: Paystack is holding the payout for approval.** It has texted a code to the business owner's phone. Type the code → **Approve payout**. No code? **Resend code**. On approval, watch card 5 for `transfer.success`.
   - `failed`: the message says why (e.g. transfers not enabled).

Keep Paystack's transfer approval switched on: in live mode it means every payout of guests' money needs a code from the owner's phone. The code itself is never stored or logged.

## 5. Webhook events received

The last 25 events Paystack sent that passed the signature check: `charge.success`, `refund.processed` / `refund.failed`, `transfer.success` / `transfer.failed` / `transfer.reversed`, and `charge.dispute.create`, a chargeback: answer it in Paystack, and follow it in **System → Corrective actions**. Each is stored once and then handled by a background job, usually within a few seconds (D71). Each row shows reference, amount, Paystack's status and **Handled**:

- **processed**, with what happened underneath, e.g. "booking confirmed", "booking paid", "refunding: late_payment";
- for a refund, how it was found: "by Paystack's id", "by our own reference" or "by its payment and amount", and "the notice had no id" when it had none (D341);
- **ignored**: not a booking's payment (card 1's `TEST-…` charges, or a refund made outside the site);
- **received**: still waiting for the job (refresh);
- **failed**: the job gave up after about an hour of retries; the note says why.

Never the customer's details. Click refresh after each step.

- **Empty after a payment:** the webhook URL in Paystack isn't set (Settings → API Keys & Webhooks → `https://<site>/api/payments/webhooks/paystack`), or signatures fail (Railway logs show `401` on that path).
- **Repeats:** Paystack retries; each event is stored and handled once.

## 6. Book a test day

Books through the same route guests will use (`POST /api/bookings`, D69), so you can try holds before booking opens. Choose an occasion, a date, guests and (for a stay) nights. **Stops** is optional: leave it empty for the occasion's own day, or type product slugs such as `senchi-f2`. **Departure** picks a time where a stop runs more than once a day.

**Book** shows the booking code, its status, the total, what is paid now, the balance and its date, the time the places are held until (15 minutes unless System → Bookings says otherwise), and each stop with its date, time and line status (`held`, `requested` or `to_price`). **Send the same booking again** repeats the exact request with the same key: you get the same booking, not a second one. **Check status** reads it again; after 15 minutes unpaid it shows `expired` (within about a minute).

If a stop is full or closed you get a red notice saying which. An occasion that books by quote (Team day-out) gives `requested` with nothing held.

**Pay GH₵…** (D72) appears while the booking has something to pay. The amount is worked out by the server: the deposit first (or the whole total for a day trip or a trip within a week), then the balance. It opens Paystack's checkout; with a test key pay with a test card or the MTN test number. Paystack sends you back here and the card shows **Waiting for the server to hear from Paystack…** for a few seconds, then the new status (`confirmed`, or `paid` once everything is in), the amount paid, and a list of payments with their references (`SNCH-…-1`, `SNCH-…-2`). Tapping Pay twice within 30 minutes opens the same checkout, not a second one. After the 15 minutes run out unpaid, Pay is refused: book again.


**Partner answers** (D80). A stop the partner must confirm shows `requested` in the Line column. Once paid, the booking is `awaiting_partner` and the line says when the partner must answer by. **Partner said yes** records a yes: when no stop is left waiting, the booking is `confirmed` (or `paid` if everything is in). **Partner said no** cancels the whole booking, gives its places back and refunds every payment in full; you need two-step sign-in for it. With no answer by the time shown, the site does the same on its own within a minute.

**Quotes** (D81). A Team day-out, a group above its host's size (10 unless the host or System → Bookings says otherwise), or a day with a stop that has no price yet books as `requested`. Card 6 then shows **Quote it**: a price in cedis for each stop, the last day the quote can be paid, and a note the guest will read. **Send quote** makes it `quoted` with the total, what's due now (50% for a Team day-out, or all of it within 7 days of the trip) and the balance date; **Pay** then charges that. Change any price and **Update the quote** until it's paid. After its last day it can't be paid and turns `expired` within a minute.

## 7. Daily check with Paystack

Every night at 02:13 the site lists the day before's Paystack transactions and checks each against the booking it belongs to (D82). The card shows the last 14 days: the result (**ok**, **problems** or **failed**), how many transactions Paystack had, how many matched, how many it **applied** (paid at Paystack, but the notice never reached the site: the booking is confirmed as if the notice had come), and how many were console tests. Under a day with problems, each one is listed with its reference, what kind it is, and both amounts:

- **amount_mismatch**: Paystack and the booking disagree on the amount or currency;
- **unknown_reference**: a booking reference paid at Paystack that the site has no payment for;
- **paid_here_not_there**: marked paid on the site, but Paystack says reversed or failed;
- **missing_at_paystack**: marked paid that day on the site, but not in Paystack's list;
- **missed_notice**: applied by the check; worth knowing because it means a notice went missing.

Pick a day and tap **Check this day now** to run it again (it replaces that day's result). **failed** means Paystack couldn't be reached; the reason is shown. The check never refunds or moves money.

## 8. Needs attention

Money the site handled on its own or couldn't finish (D83): refunds it made automatically (a late payment whose places had gone, a second payment, money for a cancelled booking), payments that didn't match their booking, Paystack notices it gave up on, partners who said no or didn't answer, refunds Paystack refused or failed, refunds it gave no clear answer to (a gift card's buyer included, D343, D368), money owed that a restart kept you from hearing about (#847), news of a refund that could be about more than one (D341), a message about the weather that couldn't be sent to a partner or the host's staff (#949: it says who to call and what to tell them), a partner nobody could ask for a booking or tell of an order from a flat, and an order at a host nobody has seen (#1007), and what the daily check found. Each line shows its kind, the booking code, the Paystack reference, the amount, what happened, and whether you were emailed about it. The email goes to the super admins (or the addresses in `NUXT_ATTENTION_EMAILS`) as soon as it happens, and says what to do next.

Tap **Mark resolved** once it's handled; **Show resolved** brings resolved items back. "not sent: Email is not configured" means the Resend key isn't set on that server; the item is still listed. These alerts can come to your phone too: [WhatsApp, Alerts on your phone](35-whatsapp.md#alerts-on-your-phone).
