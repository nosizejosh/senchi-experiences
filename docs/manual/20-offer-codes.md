---
title: "Offer codes: the launch code, why a code may not apply, and how to change one in the back office"
order: 20
audience: [sys-admin]
---

# 20 Offer codes

Who this is for: 82Brands staff. Growth and Finance can read it in the repository, `docs/manual/20-offer-codes.md`. The rules are decisions D100 and D126 in `docs/decisions.md`. Josh confirmed them on 15 December 2026.

## The launch code

| Code | Occasion | Amount off | Minimum spend | Bookings |
|---|---|---|---|---|
| LAUNCH | Lake day-out | GH₵150 | none yet | first 20 in all |
| LAUNCH | Romantic weekend | GH₵250 | none yet | (shared) |

- **The full amount comes off**, as advertised. It isn't reduced to what 82Brands keeps on the day. The 20 bookings limit the cost to at most GH₵5,000, and it comes out of 82Brands' margin. Partners are paid their full rate.
- **"A weekend" means Romantic weekend only.** The code doesn't apply to Funeral weekend, Business trip, A stay by the Volta or any other occasion. Ads and posts should say "Romantic weekend".
- **A minimum spend** can be set for each occasion. It must be more than the amount off. Finance sets LAUNCH's figures once partners' written rates are in. Until then there is none.

## What the guest sees

The guest types the code under the Book sheet's total (**Have an offer code?**). Capitals, spaces and dashes don't matter. The amount comes off the whole day and the deposit follows. A guest always pays at least GH₵1.

Example (worked out by the quote engine in `scripts/promo-check.mjs`): a Lake day-out for 2 at GH₵400 a person is GH₵800. With GH₵150 off, it's **GH₵650**, all paid when booking (day trips are paid in full).

When the code doesn't apply, the price stays without it and the guest is told why:

| Why | What the guest reads |
|---|---|
| Not a code we have, or switched off | That code isn't one I know. Check the spelling? |
| Another occasion | That code is for another kind of trip, so it doesn't change this one. |
| Before its first day / after its last | That code doesn't start yet. / That code has ended. |
| All its bookings are taken | That code has been used up. The price is without it. |
| Below the minimum spend | That code is for trips of GH₵900 or more, so it doesn't change this one. (with the minimum for that occasion) |
| A big group, or an occasion the host prices | Your host prices this day for your group, so a code can't come off it. |

Example of a minimum (from the same check): with a GH₵900 minimum on Lake day-out, the GH₵800 day above stays at **GH₵800**. At a GH₵800 minimum, the code applies and it's GH₵650. The minimum is compared with the day's total **before** the code.

**What counts as a use:** a booking waiting for payment (until its 15-minute hold runs out), any booking paid or partly paid and not undone (waiting for a partner, confirmed, balance due, paid, completed), and one the guest cancelled that kept something. An expired hold, a request the host prices, a booking a partner turned down, or one refunded in full gives its use back. A booking made below the minimum doesn't carry the code and uses nothing.

## How to change a code

Since #62 (D171), offer codes are set in the back office: **System → Gift cards and codes → Offer codes** (sys-admins with two-step sign-in). See [25 Gift cards and codes](25-gift-cards-and-codes.md#offer-codes).

1. **Add a code** or **Edit** one: the name guests see, the amount off and the minimum for each occasion (in cedis), how many bookings, the first and last day, and whether it is on. Say why: the reason goes in the history and the audit log.
2. The change applies at once to new quotes and bookings. Bookings that already carry a code keep their discount.
3. Check: in the planner, build a day for that occasion and type the code under the total.

`seeds/promo-codes.json` loads a code only the first time, when it isn't in the database yet. After that, changing the file changes nothing: change the code here.

To withdraw a code, switch it off. Guests then read it as a code we don't know.
