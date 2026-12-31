---
title: "Gift cards, referral codes and affiliates: what guests see and how to set the rules"
order: 25
audience: [sys-admin]
---

# 25 Gift cards and codes

Who this is for: 82Brands staff. Finance and Growth set the figures. The rules are decisions D170 and D171 in `docs/decisions.md`, agreed by Josh on 16 December 2026. Every figure below is a first value, an estimate until Finance and Growth set it in **Settings**.

Everything starts **off**. Nothing is sold, given or counted until a sys-admin turns it on in Settings.

## Buying a gift card

A guest opens **/gift**, picks an amount (the amounts on sale, or another whole-cedi amount in the range), says who it's for and who it's from, can add a message, and gives an email or a Ghana mobile number to send it to. They pay on Paystack.

- The card is made **only when Paystack confirms the payment** for the right amount. A payment for a different amount makes no card and is raised in Money that needs you.
- The card goes to the email or number given, through the outbox (D88): while messages aren't live (staging), only addresses on the allowlist get it, and a held card is not sent later. The buyer can always open the card's page from the link Paystack returns them to.
- Paystack's own receipt goes to 82Brands' contact address, never to the card's address, so a gift isn't spoiled.
- When a guest asks to be forgotten, cards sent to their phone or email lose the address, names and message, and keep working; the same happens 24 months after a card's use-by date, by default (System → Guests and data).
- The card's own page (its link in the message) shows who it's for, the message, the code, what's left and the use-by date. It never shows the buyer's email or number.
- Codes look like `SNX-7K2Q-M4PA-9XRT`. Capitals, spaces and the letters O, I and L typed for 0 and 1 don't matter.

Example: a GH₵300 card bought on 16 December 2026 can be used until 16 December 2027 (12 months), and refunded to the buyer until 30 December 2026 (14 days) if it hasn't been used at all. Set the months to 0 and a card never runs out. Whether a card is taxed when it's sold or when it's spent is set in System → Taxes ([30 Taxes](30-taxes.md)).

## Paying with a gift card

A card also pays for an order from the menu in a flat, if it holds enough for all of it ([37 In-stay ordering](37-in-stay-ordering.md#what-the-guest-does)).

After booking, the guest taps **Pay with a gift card** on their booking page and types the code. The card pays what's due now, up to what's on it.

- **Part of a deposit:** the places stay held for the rest of their hold (15 minutes unless System → Bookings says otherwise) and the guest pays the rest on Paystack. If the time runs out first, what the card paid goes straight back onto it.
- **More than what's due:** the rest stays on the card for another trip.
- **Refunds** of a card payment (a cancellation, a partner saying no, a refund in the payments console) go **back onto the card at once**, never to cash, and its use-by date moves to at least 30 days away.
- The receipt says "by gift card ending 9XRT".
- Ten wrong codes a minute from one place, or 30 a day on one booking, and the guest has to wait: codes can't be guessed.

## Friends' codes (referral)

- A guest gets their own code after their first completed trip (or first paid booking, a setting). It shows on their booking page with **Share on WhatsApp** and **Copy code**. It starts with their first name: `AKO-7K2Q`.
- A friend types it on the Book sheet and gets GH₵100 off a first booking of GH₵500 or more. It can't be used on the owner's own phone or email, or for a friend's second booking.
- Once the friend's trip is done (paid, and every day of it past), the owner gets a GH₵100 gift card by text or email, up to 10 a year. A trip refunded in full earns nothing, even if they kept something they ordered in the flat. One refunded in part gives a smaller card, in proportion to what was kept (a setting: it can stay whole): GH₵50 kept of GH₵450 gives GH₵11.11. While a refund is on its way, the card waits.

Example (from `scripts/gift-card-check.mjs`): a friend's day for 2 at GH₵250 a person is GH₵500; with the code it's **GH₵400**.

## Founding guests

Invitations for the first weeks after the rooms open (#65, D315). A founding guest types their code on the Book sheet and gets a percent off **the host's own rooms** on the trip. Boat trips, meals and partners' rooms keep their price.

- **The offer** is in Settings: 25% off, for arrivals over 10 weeks from the first night you choose, 24 stays in all, and whose rooms. It can't be on without a first night.
- **An invitation** is for one booking. A booking that is let go or refunded in full gives it back.
- The Book sheet and the booking page say what we ask in return: a 10-minute call after the stay, and photos only if they say yes. **Never ask for a review in return for the discount:** Google takes such reviews down. Ask every guest for one after their stay instead.

Example (from `scripts/founding-check.mjs`): two nights at GH₵704.01 are GH₵1,408.02; 25% is GH₵352.00 off, so **GH₵1,056.02**.

## Affiliates' links

An affiliate is a partner organisation or a person (a creator, an HR contact) with a link: `https://<site>/?ref=<their-name>`.

- A booking that came by the link within the window (30 days after the first click) is theirs. Settings can give the guest money off on the link too (none at first).
- Once the trip is done and not refunded, and no refund of it is still on its way, they earn their share of what 82Brands kept: each partner stop's price less the partner's rate, less any money off, less Paystack's fee (1.95%, System → Payments) on what came in by Paystack. The first value is 10% of that, or their own share set on their row.
- **If part of the trip is refunded,** their share falls in proportion to what was kept, a fixed amount too. System → Gift cards and codes → **Settings** can keep it whole instead, for bookings made after you change it. A trip refunded in full earns nothing, whatever was ordered in the flat. Beside a trip that was kept, an order in the flat counts by what was kept of it.
- **A trip a company paid by bank transfer** earns too, as one paid by Paystack does.
- What they're owed is listed under **Affiliates**. Pay them by Paystack transfer or by hand, then **Mark paid** with the transfer's reference. Less than GH₵50 carries to next month.

Example (from the check): 2 people at GH₵250 on a stop the partner is paid GH₵200 for: GH₵100 kept, less GH₵50 off on the link, less GH₵8.78 Paystack fee on GH₵450 = **GH₵41.22** margin; 10% = **GH₵4.12**. If GH₵400 of the GH₵450 is refunded, a ninth of that margin counts: **GH₵4.58**; 10% = **GH₵0.45**.

## In the back office (82Brands)

**System → Gift cards and codes**, sys-admins only. Saving anything needs two-step sign-in and a reason.

- **Gift cards:** sold and spent this month, what's still on cards (owed to guests as trips), cards running out in 30 days, and each card by its last four characters. **Freeze** stops a card paying (a code someone shouldn't have); **Refund to buyer** sends an unused card's money back through Paystack, within its refund window. Neither can be done without a reason and a tick.
- **Monthly totals for Finance** (under Gift cards, #538, D227): for each month, cards sold and for how much (with the taxes in them while cards are taxed at the sale), rewards given (referrals and tips), spent on trips, refunded back onto cards from booking refunds, refunded to buyers and the taxes in those cards, expired with money on them, held at the month's end, and Paystack's fee on the cards sold (an estimate; a refund to the buyer doesn't bring it back). Reports counts no fee when a card is spent. A refund to a buyer that Paystack turned down comes off refunds to buyers in the month it was turned down, so that month can show a minus. Choose the months and download the **CSV** for Money OS. A month marked **check** (`check` in the CSV's `adds_up` column) has movements that don't add up to its change in what's held: look at it before copying. A refund back onto an expired card brings it back, so the months since it expired change: copy those months again. Totals only.
- **Referral codes:** who has one (first name only), how many friends booked and what it has earned.
- **Affiliates:** add or change one (link name, own share, Paystack's recipient code, never a phone number). **Who they are** can be put right until they've been paid or a payment is on its way (give the new one's payout recipient too: the old one is cleared); after that it's fixed, because their payments and tax are filed under it. For someone else, turn this one off and add a new affiliate. You can also copy their link, and see what's not on a payout yet, what's on the payout list and what's paid. Affiliates are paid on **Payouts** each month for the month before ([18 Affiliates](18-payouts.md#affiliates)); **Mark paid by hand** is only for this month's earnings, paid early outside the list; last month's are refused there and paid on Payouts.
- **Offer codes:** add or change a code by occasion. See [20 Offer codes](20-offer-codes.md#how-to-change-a-code).
- **Founding guests:** the stays taken, every invitation and the booking that used it. **Make invitations** (1 to 50 at a time) shows the codes to copy; nothing is sent. Keep your own list of who has which: no name is stored. **Turn off** stops one that wasn't used.
- **Settings:** every rule above, with **Review and save** showing each change before it's saved, and the history of who changed what and why. Values outside the allowed range are refused (a GH₵2,000,000 card can't be sold by a typo). Changes apply from then on: a card or a booking keeps the terms it was made under.

Fixed, not settings: a card is never swapped for cash or moved to another card, and is made only on a payment Paystack confirmed.
