# Senchi test plan: taxes

Taxes and withholding tax are settings in System → Taxes, and every bill shows what is in its total (#549, D215, D216). Prices include taxes: switching a tax on changes how a price splits, never the price the guest pays. Run on staging (develop) with Paystack's test card or test mobile money. The amounts below were worked out by running the code with this test data (`scripts/tax-check.mjs`, `tests/unit/catalogue/tax.test.ts`, `tests/unit/booking/receipt.test.ts`).

The rates are first values from the VAT Act 2025 (Act 1151) and GRA's withholding table. They are not advice: the accountant confirms them before anything is switched on in production.

## 0. Test data

| What | Value |
| --- | --- |
| Occasion | **Anniversary or birthday**: 30% deposit, the rest 7 days before |
| Product | **Test lake cruise**, an **experience** supplied by a test partner: per person, **instant**, guest price **GH₵250**, net rate **GH₵200**, published, 10:00 daily, 60 places |
| Transfer | **Test transfer**, a **transfer** from the same partner: per booking, guest price **GH₵100**, published, 10:00 daily |
| Taxes | VAT **15%**, NHIL **2.5%**, GETFund levy **2.5%** on every kind of item; tourism levy **1%** on stays, day passes, experiences and meals (not transfers or add-ons). TIN **C0012345678** |
| Withholding | **On**: services 7.5%, goods 3%, works 5%, individuals 7.5%; from a year's payments above **GH₵0** for the round (the real figure is GH₵2,000) |
| Your phone | A Ghana mobile on the staging allowlist, to receive receipts |

### 0. Set up the products · 10 min · sysadmin
**Steps:** Add the test partner, **Test lake cruise** and **Test transfer** as above in Senchi Retreat's Catalogue. Don't switch any tax on yet: section A does that.

## A. System → Taxes

### A1. Everything starts off · 3 min · sysadmin
**Steps:** With two-step sign-in on, open System → **Taxes**.

**Expected:** Four taxes, **VAT**, **NHIL**, **GETFund levy** and **Tourism levy**, each with **Charge …** off, its rate (15, 2.5, 2.5, 1), its name on bills and the items it's on. **Withhold on partner and affiliate payouts** is off. **What these settings do to a bill** shows Guest pays **GH₵950.00** and before taxes **GH₵950.00**, with no tax lines.

### A2. VAT needs the TIN · 2 min · sysadmin
**Steps:** Switch **Charge VAT** on, leave **TIN or VAT number on receipts** empty, **Review and save** with the reason "test round".

**Expected:** Not saved: the page says VAT on needs 82Brands' TIN or VAT number for receipts. Nothing changes for guests.

### A3. Switch the taxes on · 4 min · sysadmin
**Steps:** Switch all four on, type the TIN **C0012345678**, switch withholding on and set **From a year's payments above** to **0**. **Review and save** with the reason "test round".

**Expected:** The review lists each change, old value and new. After **Save**, the page shows the new values and **History** has a line with your name, the time and "test round".

### A4. The worked example · 3 min · sysadmin
**Steps:** Read **What these settings do to a bill** (Stay, 1 night GH₵600, Boat trip GH₵250, Transfer GH₵150, Offer code −GH₵50).

**Expected:** Guest pays **GH₵950.00**, includes VAT 15% **GH₵117.91**, NHIL 2.5% **GH₵19.66**, GETFund levy 2.5% **GH₵19.66**, Tourism levy 1% **GH₵6.67**, before taxes **GH₵786.10**. The parts add up to GH₵950.00. Below: a GH₵3,000 payout, withheld **GH₵225.00**, sent **GH₵2,775.00**.

### A5. Someone else saved first · 3 min · sysadmin
**Steps:** Open System → Taxes in two tabs. In the first, change the tourism levy's name to "Tourism levy (L.I. 2185)" and save. In the second, change any rate and save.

**Expected:** The second tab is refused: "Someone saved the taxes since you opened them. Open them again to see their change." Put the name back to "Tourism levy" and save.

## B. What guests see

### B1. The Book sheet · 4 min · guest
**Steps:** Signed out, on a phone, plan an Anniversary or birthday day for **2 people** with **Test lake cruise** and open **Book**.

**Expected:** Total **GH₵500**, the same as before the taxes were on. Under it: **Includes VAT 15% GH₵61.98**, **Includes NHIL 2.5% GH₵10.33**, **Includes GETFund levy 2.5% GH₵10.33**, **Includes Tourism levy 1% GH₵4.13**.

### B2. The booking page's bill · 5 min · guest
**Steps:** Book it with your phone number and your email, and open the booking page.

**Expected:** The Pay panel shows the total **GH₵500.00** and the same four lines under it. The deposit to pay now is **GH₵150.00**.

### B3. The receipt · 5 min · guest
**Steps:** Pay the deposit with Paystack's test mobile money. Read the receipt text that arrives.

**Expected:** The SMS says **GHS 150.00** paid of **GHS 500.00** (a text is too short for the taxes; its link opens B2's bill). The email receipt says "The total of GH₵500.00 includes:" and lists VAT 15% GH₵61.98, NHIL 2.5% GH₵10.33, GETFund levy 2.5% GH₵10.33 and Tourism levy 1% GH₵4.13, then "Sold by …, TIN C0012345678."

### B4. A transfer has no tourism levy · 3 min · guest
**Steps:** Plan a day with only **Test transfer** and open **Book**.

**Expected:** Total **GH₵100**. Includes **VAT 15% GH₵12.50**, **NHIL 2.5% GH₵2.08**, **GETFund levy 2.5% GH₵2.08**. No tourism levy line.

### B5. A tax hidden from guests · 4 min · sysadmin
**Steps:** In System → Taxes, switch off **Guests see it on their bill** under Tourism levy and save with a reason. Wait 15 seconds, then open B1's Book sheet again as a guest.

**Expected:** Three lines (VAT, NHIL, GETFund levy) and **Includes other taxes and levies**. The total is still GH₵500.

### B6. An item kind hidden from guests · 4 min · sysadmin
**Steps:** Switch the tourism levy back on for guests. Under **Itemise taxes on these items**, untick **Transfer** and save. Plan a day with **Test lake cruise** for 2 and **Test transfer** and open **Book**.

**Expected:** Total **GH₵600**. The lines show the cruise's taxes only (VAT GH₵61.98, NHIL GH₵10.33, GETFund levy GH₵10.33, Tourism levy GH₵4.13) and **Includes other taxes and levies**.

### B7. The breakdown off · 3 min · sysadmin
**Steps:** Tick **Transfer** again, switch **Show the taxes under totals** off and save. Open B1's Book sheet and B2's booking page.

**Expected:** Each shows only **Includes taxes and levies** under the total. A receipt sent now still lists every tax while **Receipts itemise every tax** is on. Switch the breakdown back on and save.

## C. Back office bills

### C1. The staff booking · 3 min · backoffice
**Steps:** As Senchi Retreat's owner, open B2's booking in Bookings.

**Expected:** The bill shows **GH₵500.00**, "before taxes" **GH₵413.23**, and each tax with "includes" and its rate: VAT 15% GH₵61.98, NHIL 2.5% GH₵10.33, GETFund levy 2.5% GH₵10.33, Tourism levy 1% GH₵4.13.

### C2. A rate change applies forward only · 4 min · sysadmin
**Steps:** In System → Taxes, set VAT to **10** and save. Open B2's booking again, then plan B1's day afresh.

**Expected:** B2 still shows VAT 15% GH₵61.98: a booking keeps the taxes it was made with. The new Book sheet shows **Includes VAT 10% GH₵43.10**, NHIL GH₵10.78, GETFund levy GH₵10.78, Tourism levy GH₵4.31, total still GH₵500. Set VAT back to 15 and save.

### C3. A moved booking at a new price · 5 min · backoffice
**Steps:** Change Test lake cruise's guest price to **GH₵300**. Book it for 2 again, pay the deposit, then in Bookings **Move** it to the next day without keeping the old price, with a reason.

**Expected:** The booking's total is **GH₵600.00** with VAT GH₵74.38, NHIL GH₵12.40, GETFund levy GH₵12.40, Tourism levy GH₵4.96. Set the price back to GH₵250.

### C4. The monthly totals · 4 min · backoffice
**Steps:** Open Reports for this month and download the CSV.

**Expected:** A **Taxes in it** column. B2's GH₵150.00 deposit adds **GH₵26.03** to it (its share of the booking's taxes). **Kept** is takings less refunds, fees, partners and taxes. The CSV has **taxes_ghs** after partners_paid_ghs.

### C5. The margin on the pricing page · 3 min · backoffice
**Steps:** Open Test lake cruise in Catalogue and read the price preview.

**Expected:** It lists the guest price, each tax "in it" (VAT 15%, NHIL 2.5%, GETFund levy 2.5%, Tourism levy 1%), Paystack's fee, the partner's rate and what we keep, which is lower than with the taxes off.

### C6. A markup that doesn't cover the taxes · 3 min · backoffice
**Steps:** Make a new experience in Catalogue with the partner's net rate **GH₵200** and markup **15%**, with every tax on.

**Expected:** Guest price **GH₵235** a person. The preview lists VAT 15% −GH₵29.13, NHIL 2.5% −GH₵4.86, GETFund levy 2.5% −GH₵4.86, Tourism levy 1% −GH₵1.94, Paystack fee −GH₵4.58, the partner's rate −GH₵200, and **We keep −GH₵10.37** in red, with "We lose GH₵10.37 on each sale once taxes are taken out. Raise the markup to keep something."

## D. Withholding tax on payouts

### D1. The payout list · 5 min · sysadmin
**Steps:** Once B2's trip has happened (on staging, ask a sys-admin to move its day to last week), open Payouts and build the list.

**Expected:** The test partner's line: due **GH₵400.00** (2 × GH₵200), "withholding tax 7.5% −GH₵30.00", to pay **GH₵370.00**.

### D2. Mark paid · 3 min · sysadmin
**Steps:** **Mark paid** with the reference "momo-test".

**Expected:** The amount to confirm is **GH₵370.00**. Once marked, the payout shows paid, GH₵370.00 sent and GH₵30.00 withheld.

### D3. The statement · 3 min · sysadmin
**Steps:** Download the test partner's statement for the trip's month as CSV and as PDF.

**Expected:** A withholding line for the payout: 7.5%, due GH₵400.00, −GH₵30.00, sent GH₵370.00. The PDF says it's held back for GRA, a credit against the partner's income tax.

### D4. What the partner sees · 3 min · backoffice
**Steps:** Sign in as the test partner and open **Money**.

**Expected:** The payout shows **GH₵370.00** sent and, under it, due GH₵400.00 and withholding tax GH₵30.00.

### D5. Below a year's threshold · 3 min · sysadmin
**Steps:** Set **From a year's payments above** back to **2000** and save. Make, pay and complete another 2-person cruise booking, and build the list.

**Expected:** GH₵400.00 due and nothing withheld: with D2's GH₵370.00 the partner's year is still under GH₵2,000.

## E. Gift cards

### E1. A card with no end date · 3 min · sysadmin
**Steps:** In System → Gift cards and codes → Settings, set how long a card lasts to **0** months and save. Open **/gift** as a guest.

**Expected:** The page says **It never runs out**, on any day or stay sold here. A card bought now says "It never runs out." on its page, with no use-by date.

### E2. Taxed at the sale · 6 min · sysadmin
**Steps:** In System → Taxes, under Gift cards, set **Taxed** to at the sale, as an **Experience**, and save. Buy a GH₵300 card at /gift and open its page.

**Expected:** The card's page shows GH₵300 and under it **Includes VAT 15% GH₵37.19**, **Includes NHIL 2.5% GH₵6.20**, **Includes GETFund levy 2.5% GH₵6.20**, **Includes Tourism levy 1% GH₵2.48**. Put **Taxed** back to when it's spent.

## F. Totals that say what they include

The rest of the totals itemise their taxes too (#568, D225). Start with the four taxes on, every tax shown to guests, and gift cards taxed when spent. Amounts worked out by running the code (`tests/unit/catalogue/tax-itemise.test.ts`, `scripts/tax-check.mjs`). One withholding threshold for a partner that is also an affiliate is checked by `scripts/tax-check.mjs`, not by hand.

### F1. The planner's total · 3 min · guest
**Steps:** On a phone, plan **Anniversary or birthday** for 2 with only **Test lake cruise**.

**Expected:** Under the total of **GH₵500**: "1 of 1 stops priced, including GH₵86.77 in taxes and levies".

### F2. Keep or skip · 3 min · guest
**Steps:** Open **/plan/anniversary-or-birthday/ideas** for 2 and keep **Test lake cruise** only.

**Expected:** The dock shows **GH₵500** and under it "Includes GH₵86.77 in taxes and levies".

### F3. A tax hidden from guests · 4 min · sysadmin
**Steps:** In System → Taxes, switch off **Guests see it on their bill** under Tourism levy and save with a reason. Wait 15 seconds and reload F1's plan. Switch it back on afterwards.

**Expected:** "including taxes and levies", with no amount.

### F4. A group's shares · 10 min · guest
**Steps:** Share F1's plan with a second phone, book it for 2 from the group page, and as the organiser choose to split it equally between the two of you.

**Expected:** Under what's paid: "The total includes GH₵86.77 in taxes and levies." Under the organiser's GH₵250 share "… share includes GH₵43.39 in taxes and levies" and under the second person's "… share includes GH₵43.38 …" (the last share takes the remainder, so they add up to GH₵86.77). Each phone says "Your share" for its own.

### F5. A refund receipt · 8 min · backoffice
**Steps:** Book F1's day with your test email and pay the 30% deposit (GH₵150). In the back office, **Cancel the booking**, choose **Full refund** and give a reason in **Why does everything go back?** ("test round"). Wait for the refund receipt.

**Expected:** The receipt says "The refund of GH₵150.00 takes back:" then VAT 15%: GH₵18.59, NHIL 2.5%: GH₵3.10, GETFund levy 2.5%: GH₵3.10, Tourism levy 1%: GH₵1.24.

### F6. A gift card's taxes before paying · 3 min · guest
**Steps:** As in E2, set gift cards to be taxed at the sale as an **Experience**. Open **/gift** and choose **Another amount**: 500.

**Expected:** Above **Pay GH₵500**: Includes VAT 15% GH₵61.98, Includes NHIL 2.5% GH₵10.33, Includes GETFund levy 2.5% GH₵10.33, Includes Tourism levy 1% GH₵4.13. Choosing another amount changes them.

### F7. A booking paid by such a card · 8 min · guest
**Steps:** Buy F6's GH₵500 card. Book F1's day and pay the GH₵150 deposit with the card's code. Open the booking's **Pay** tab. Put **Taxed** back to when it's spent afterwards.

**Expected:** Under the payments: "GH₵150 of it was paid by a gift card whose taxes were charged when the card was bought, so they aren't charged again. The payment's email receipt says "This payment of GH₵150.00 was by a gift card whose taxes were charged when the card was bought, so they aren't charged again."

## G. Withheld for GRA

What 82Brands held back each month, by payee, for Finance to remit (#555, D226). Run after D2 and D3, on the month the payout was marked paid. Amounts from `scripts/tax-check.mjs`, which also checks an affiliate that is a partner shows as that one partner, and that a payment with nothing withheld isn't listed.

### G1. The month's list · 3 min · sysadmin
**Steps:** System → Taxes → **Withheld for GRA**, with this month in From and To.

**Expected:** This month, "remit by" the 15th of next month, and the test partner as a payee: 1 payment, due GH₵400.00, rate 7.5%, withheld GH₵30.00 (with any other payee paid this month above or below it, by name). The month's total is the sum of what's withheld.

### G2. The CSV · 2 min · sysadmin
**Steps:** **CSV**, and open it.

**Expected:** A row for the test partner: month, remit by, its name, its TIN (empty until G6), partner, 1, 400.00, 7.5%, 30.00; then the month's total row. No guest's name and no booking code anywhere.

### G3. A month with nothing withheld · 1 min · sysadmin
**Steps:** Set From and To to a month before any payout was paid.

**Expected:** That month says "Nothing withheld."

### G4. Not for a host · 2 min · backoffice
**Steps:** Signed in as a host owner (not a sys-admin), open `/api/admin/withheld?from=2027-01&to=2027-01` in the browser.

**Expected:** Refused (403); System isn't in their menu.

### G5. From after To · 1 min · sysadmin
**Steps:** In **Withheld for GRA**, set From to a month after To.

**Expected:** "Choose a From month on or before the To month." and no list; the CSV button is off.

### G6. A payee's TIN · 3 min · sysadmin
**Steps:** In **Withheld for GRA** on the month from G1: read the line under the month, then the test partner's **TIN** column. Tap **Add TIN**, type "TIN 123" and look at the box; then type "c001 234 5678" and **Save**. Download the **CSV** again.

**Expected:** Before: "1 payee has no TIN yet. Add their TIN or Ghana Card PIN before filing: GRA's return asks for it." and **Add TIN** beside the partner. "TIN 123": "A TIN (C0012345678) or a Ghana Card PIN (GHA-123456789-0)" and **Save** can't be tapped. After saving: "TIN saved", the TIN column says **C0012345678** with **Change**, and the line about missing TINs is gone (if no other payee lacks one). The CSV's row has C0012345678 after the partner's name. The history (audit log) says a TIN was set, without the number.

### G7. Not without two-step sign-in · 1 min · sysadmin
**Steps:** With two-step sign-in off on your account, change a payee's TIN.

**Expected:** **Not saved**, asking you to turn on two-step sign-in in Settings → Security.
