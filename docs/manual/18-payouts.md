---
title: "Payouts: paying partners and affiliates, and their statements"
order: 18
audience: [host]
---

# 18 Payouts: paying partners and affiliates, and their statements

**Who:** everyone in a host organisation can read what partners are owed and download statements. Owners and admins can build the list and mark a payout paid, with two-step sign-in (Settings → Security). Only 82Brands' sys-admins, with two-step sign-in, can pay by Paystack transfer. What 82Brands owes the host for its own stays and experiences is on it too ([Paying a host](#paying-a-host)). Partners don't see this page; they set where they're paid and see their own payouts and statements under **Your money** ([23 Partners](23-partners.md#your-money)).

Back office → **Payouts** (#46, D124).

## What is owed, and when

Every **Monday at 06:07** the list builds itself: every stop delivered up to the Sunday just gone, and every late cancellation, joins the partner's open payout. A partner has one open payout at a time; whatever comes in later joins it until it's paid. **Build the list now** does the same at any time (taking stops up to yesterday) and moves no money.

A partner is owed for:

- **A stop delivered:** a stop on a booked trip (paid, or deposit in) once its day has come. They get units × their rate: the net rate, or on a commission deal the guest price less our commission. The rate is the one on the day the guest booked, so a new rate card never changes what was sold.
- **A late cancellation:** when a guest cancels a stop the partner had committed to (instant, or they said yes), the partner keeps their share for the notice given: nothing at 14 days or more, half at 7 to 13 days, all under 7 (the agreement's scale, or the product's own Schedule A row). Nothing is owed when you gave a full refund because the partner or the weather stopped the day, or when the partner said no.

Your own stays and experiences are on a payout of their own, which 82Brands pays: see [Paying a host](#paying-a-host). Affiliates are on the list too: see [Affiliates](#affiliates). A stop with **no rate** is listed in yellow at the top: set the product's net rate in the catalogue and it joins the next list.

Each payout says how long its oldest stop has waited; the aim is to pay within 7 days of the service, and anything older turns red. Tap **See the stops** on a payout for each booking, stop, units, rate and amount. "Today's rate" means the stop was booked before rates were copied onto bookings, so today's product rate was used.

## Paying by mobile money

1. Send the amount shown to the partner's mobile money yourself.
2. Tap **Mark paid** and type the transaction reference from the send (4 to 40 letters, digits, dots or dashes).

If the list changed since you opened the page, it refuses and asks you to look again. A paid payout moves to **Paid** with its date and reference.

## Pay now by Paystack transfer (82Brands) <!-- for: sys-admin -->

This is only for sys-admins, and only when transfers are switched on (`NUXT_PAYOUTS_ENABLED`). Otherwise the page says so and you pay by hand.

1. **The partner sets its mobile money** under Your money, or you register it for them in the card at the bottom: the name on the account, the number and the network. The number goes to Paystack; we keep Paystack's codes and the last three digits. An account the partner changed itself can't be paid for 24 hours (System → Payments can change that), and the card says from when. If a partner says they didn't change it, ring them on a number you already had, then register the right one yourself.
2. Tap **Pay now** and confirm the amount. Paystack takes it from the 82Brands balance and texts the business owner (Josh) a code. Pay now stops at GH₵20,000 a transfer (D12; System → Payments can change it, up to Paystack's own GH₵50,000); above that, pay by hand.
3. Type the code and tap **Approve the transfer**. **Send a new code** asks Paystack for another.

The payout turns **Paid** when Paystack's own record says the money went.

- **Failed: still owed:** Paystack said no (for example, the balance was too low) or the transfer was reversed. Pay it again, or by hand.
- **Sending** with "No clear answer": Paystack didn't answer, so the money may or may not have gone. Don't pay by hand. Tap **Check with Paystack**; it never sends twice by itself. If Paystack still has no such transfer 10 minutes after the send, the check marks it owed again. A transfer still sending after 30 minutes, or one that fails or is reversed, is emailed to you as money that needs attention.

## Partners paid at checkout

82Brands can switch on **Pay partners their share at checkout** (System → Payments). Paystack then sends a partner its share the moment the guest pays, but only on the payment that completes a booking, once no stop is waiting for an answer, and only when the partner would keep all of it if the guest cancelled (under 7 days before, on the usual terms). If the payment is a balance and doesn't cover the whole share, part of it goes and the list pays the rest. Everything else is paid from this list.

The list takes off what a partner already has:

- A payout covered whole goes straight to **Paid**, "by Paystack at checkout". One covered in part says how much went when the guests paid and what's **left to pay**. Pay only that.
- **Paid at checkout** lists shares no payout has counted yet:
  - **Paid ahead of the day:** nothing to do. It comes off that stop's payout after the day.
  - **Theirs: the guest cancelled late:** nothing to do. The next list counts it.
  - **Comes off their next payout:** the booking was refunded, the stop ended, or the partner was paid for it twice, so the partner has money it isn't owed. If Paystack took it back with the refund, or the partner returned it, a sys-admin taps **It came back**.
  - **Check in Paystack:** Paystack's record didn't show the share we asked for. That payout can't be paid until a sys-admin looks the payment up in Paystack and taps **It reached them** (with how much did) or **It never left**.

A booking whose share has gone to a partner can't be moved to another day: cancel it and book the new one.

## Monthly statement

Pick the partner and the month, then **PDF** or **CSV**. It lists each stop on a payout whose trip day was in that month (a late cancellation too): booking code, stop, units, rate, the share kept for a late cancellation, the amount, which payout it's on, and when and how it was paid. Stops join a payout when the list is built, so take a month's statement after the Monday that follows it. Then it gives the totals: owed, paid and still owed. It has no guest names or numbers, so you can send it to the partner as it is.

## Paying a host

Guests pay 82Brands for a host's own stays and experiences, so 82Brands pays the host (#730). Once 82Brands has switched the host on, its own stops join a payout marked **Own stops, paid by 82Brands**.

- **How much:** your price for each stop, less any taxes in it, which 82Brands pays. An offer code or a friend's code never lowers it. Your own founding-guest offer does.
- **When:** once the guest has paid the whole booking and the day is over; a stay, once your guests have left. If a guest cancels late, you get the share your terms kept, or your part of what was paid when that is less. Something ordered during a stay counts once you tap **Done** on Today.
- **From when:** stops over from the day 82Brands switched you on. Anything before that is paid the way you agreed.
- **If money goes back to a guest** before we pay you, your part goes down by the same share.
- **Waiting stops:** the page names each one and why: the guest or company still owes some, a refund hasn't gone yet, or it isn't marked done. They join by themselves once that is settled.
- **Where we pay you:** an owner or admin sets your mobile money at the top of Payouts, with two-step sign-in (Settings → Security). We keep only its last three digits. A change waits before it is paid (24 hours unless 82Brands set another time), and your owners and admins are emailed.
- **What 82Brands charges:** the page says it at the top; nothing unless 82Brands has told you otherwise. A commission is a share of your price before taxes, shown on each stop; a booking keeps the one it was made under. A subscription comes off your payouts once each month is over; what a payout can't cover waits for the next. Months not paid yet are listed under it, and any 82Brands has written off.
- **Statement:** under Monthly statement, pick **This host, for its own stops**.

Only 82Brands marks these paid.

### Hosts' payouts (82Brands) <!-- for: sys-admin -->

System → **Hosts' payouts** lists every host with what it is owed, how many stops wait, and whether it has a payout account. **Open** one to build its list, register its mobile money, **Mark paid** or **Pay now**, exactly as for a partner.

**Paying hosts** at the bottom is what every host has; the same card inside a host is that host's own. It is **Off** until you change it, and payouts must be switched on first. The host can't change it.

- **On:** stops that are over from today join. Pay anything older by hand: it never joins, so nothing is paid twice.
- **Off:** its stops come off the list and nothing can be paid from it. For 82Brands' own hosts, or one you pay another way.
- Off and on again starts from that day. Pay by hand what was owed before.
- If payouts are ever switched off for everyone, set a host to **Off** before you pay it by hand. The page names any still on. Otherwise its stops join again, and its subscription is charged for that time, when payouts are back.
- A company's cancelled booking that you settled with it by hand joins only when its shares are put on the list ([31 Companies](31-companies-and-invoices.md)). Otherwise pay the host's share by hand too.

**What 82Brands charges a host** is the other card, for every host or for one: a commission (0 to 30%) or a subscription a month. Both are 0 until you set them.

- A new commission percent applies to bookings made from then on.
- Changing between the two, or a subscription's amount, starts with the next month. A subscription only comes off what you pay the host.
- **A month charged by mistake:** open the host, find the month under what it is charged, and press **Write off**. Say why and tick that it was a mistake. The host's next payout gives it back at once, the month is never charged again, and it leaves Reports and Our margin. It can't be undone.
- A month that isn't listed was taken by a payout that is on its way or paid. Pay the host back by hand if it was wrong.
- After a write-off, that month's **Subscription** in Reports goes down: tell Finance to copy the month again.
- A payout the subscription takes whole says **nothing to send yet**. It stays open for the next stops.

"Changed since the list was built" means money went back to a guest, or the booking changed. Tap **Build the list now**, check the new amount, and pay that. A refund you make after a host was paid isn't taken back by itself.

## Affiliates

An affiliate (a creator, an HR contact or a partner, D171) earns a share of each booking that came by their link, once its trip is done. They're paid on this list once a month (#533, D228):

- The first build of a month adds each affiliate's earnings from trips in earlier months to their payout, marked **Affiliate**. **See the bookings** shows each booking and its share. This month's earnings wait until the month ends.
- An affiliate's payout starts only once what they're owed (across all hosts) reaches the smallest monthly payout (GH₵50 to start, set in System → Gift cards and codes → Settings). Less waits for the next month.
- 82Brands pays affiliates, so only a sys-admin can: **Mark paid** with the mobile-money reference, or **Pay now** once their Paystack recipient is set in System → Gift cards and codes → Affiliates. A host's owners and admins see these payouts but can't mark them paid. Withholding tax for a person is at the individuals' rate.
- **Tour organisers** are paid here too, as affiliates are ([41 Tour organisers](41-tour-organisers.md#pay-them)); **See the bookings** says **Share of a group trip**.
- The 7-day aim is for partners: an affiliate's payout never turns red.
- **Monthly statement:** pick the affiliate (marked "(affiliate)") and the month: each booking that earned them a share that month, the payout it's on, and when it was paid. Somebody paid in cash for tips (82Brands' own payouts) has a line for each ([92 Tips](92-tips.md#cash)). No guest details, so you can send it as it is.
