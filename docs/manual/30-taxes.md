---
title: "Taxes: what's in a price, what guests see, and withholding on payouts"
order: 30
audience: [sys-admin]
---

# 30 Taxes

Who this is for: 82Brands staff. The rules are decisions D215 and D216 in `docs/decisions.md` (#549). The rates below are first values from the VAT Act 2025 (Act 1151) and GRA's withholding table, looked up on 17 December 2026. They are not tax advice: the accountant confirms each one before it is switched on.

Everything starts **off**. Until a sys-admin switches a tax on, no price, bill or margin has a tax in it.

## What guests see

Prices **include** taxes. Switching a tax on never changes what a guest pays; it changes how the price splits, and so what 82Brands keeps.

Under a total, a guest sees what's in it, for example a day for two on a GH₵250 boat trip:

> Total GH₵500
> Includes VAT 15%  GH₵61.98
> Includes NHIL 2.5%  GH₵10.33
> Includes GETFund levy 2.5%  GH₵10.33
> Includes Tourism levy 1%  GH₵4.13

They see it on the Book sheet, on their booking page and, by email, on their receipt, which also names 82Brands' TIN while VAT is on. A text receipt names the total and links to the booking page.

Where there's no room for every line, one line says what's included (#568, D225):

- **The planner and Keep or skip:** under the running total, "including GH₵86.77 in taxes and levies" (or just "taxes and levies" when a tax is hidden from guests).
- **A group's booking:** what the total includes, and under each person's share, their share of the taxes.
- **A refund receipt:** what the refund takes back of each tax, its part of the total. A refund onto a gift card taxed at its sale takes none back.
- **Gift cards taxed at the sale:** /gift shows the taxes in the amount chosen before paying. A booking paid partly by such a card says that part's taxes were charged when the card was bought; they aren't charged again, and an affiliate's margin leaves them out.

A booking keeps the taxes it was made with. A change in System → Taxes applies to new quotes and bookings only, unless the booking's total changes later (a host's quote, a move), when its taxes are worked out again under its own terms.

## In the back office (82Brands)

**System → Taxes** (sys-admins; saving needs two-step sign-in and a reason):

- **Each tax** (VAT, NHIL, GETFund levy, Tourism levy): switch it on, set its rate and its name on bills, tick the kinds of item it's on (stays, day passes, experiences, meals, transfers, add-ons), and whether guests see it.
- **What guests see:** the taxes under totals on or off, which kinds of item are itemised, whether receipts itemise every tax whatever the page shows (on at first: a receipt is the tax record), and the TIN or VAT number for receipts. VAT can't be switched on without it.
- **Gift cards:** taxed when the card is spent (at first) or at the sale, and as which kind of item. The card's own expiry is in System → Gift cards and codes; 0 months means it never runs out.
- **Withholding tax on payouts:** on or off, the rates for services, goods, works and individuals, the threshold for a year's payments to one payee, and what each partner supplies (services unless you set goods, works or exempt).
- **What these settings do to a bill:** a worked example that changes as you edit, before you save. **History** shows each save, who, when and why.

Where the taxes show for staff:

- **A booking:** the total, the amount before taxes and every tax, even ones hidden from guests.
- **Catalogue, a product's price:** the guest price, each tax in it, Paystack's fee, the partner's rate and what we keep.
- **Reports:** a **Taxes in it** column; **Kept** is takings less refunds, fees, partners and taxes. In the CSV, `taxes_ghs` comes after `partners_paid_ghs`.
- **Payouts:** each payout shows what's due, the withholding tax at its rate and what to pay. Pay now, the transfer and Mark paid use what's left to pay. While a payout is owed it follows today's settings; once sent or paid it never changes. The partner's Money page and statement show the same three figures.
- **Affiliates:** an affiliate's earning shows the margin with its taxes taken out; marking them paid withholds at the individuals' rate (or the partner's, if the affiliate is a partner) and says what was withheld and what to send.
- **One threshold per payee:** a partner that is also an affiliate has one year: its payouts from every host and its affiliate earnings count together against the threshold, on the payout list and when its earnings are paid (D225).

Example: with withholding on at 7.5% from GH₵2,000 a year, a partner's first GH₵400 payout of the year has nothing withheld. A GH₵3,000 payout to a partner past the threshold has GH₵225.00 withheld and GH₵2,775.00 sent.

## Withheld for GRA

**System → Taxes → Withheld for GRA** (sys-admins) lists, for each month, what 82Brands held back from each payee: the payee, how many payments had tax withheld, what was due on them (what the tax was taken on), the rate and what was withheld, and the month's total with the day it must reach GRA (the 15th of the next month). Payouts count in the month they were paid, affiliate payments in the month they were marked paid. A partner that is also an affiliate is one payee. Choose the months and download the **CSV** for Finance to file and remit from. It names payees and amounts only, never a guest or a booking (#555).

GRA's withholding return asks for each payee's **TIN** (a company's, like C0012345678) or **Ghana Card PIN** (a person's, like GHA-123456789-0). Each payee row shows it, or **Add TIN**, and a month says how many payees have none. Adding or changing one needs two-step sign-in. It's kept on the partner organisation, or on an affiliate who is a person (an affiliate that is a partner uses its organisation's), so it's on every month's list and in the CSV's `payee_tin` column. The number is never logged; the history says only that it was set (#606, D257).
