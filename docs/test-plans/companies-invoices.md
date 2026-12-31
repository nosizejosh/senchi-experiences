# Senchi test plan: companies and invoices

Companies that book team days, the prices agreed with them for a year, and invoices in their name (#63, D223, D224). Run on staging (develop) as Senchi Retreat's owner, on a laptop, with taxes off in System → Taxes unless a test says otherwise. The amounts below were worked out by running the code with this test data (`scripts/corporate-check.mjs`, `tests/unit/booking/corporate.test.ts`).

## 0. Test data

| What | Value |
| --- | --- |
| Host | **Senchi Retreat**, signed in as its owner, with two-step sign-in on; a second account that is a **member** of it |
| Company | **Test Company Ltd**, address "12 Ring Road, Accra", TIN **C0012345678**, billing email your own test address |
| Products | The seeds' team-day stops, all drafts priced by quote: **Group transfer from Accra** (a group), **Resort day pass with lunch** (a person) and **Island cruise on the Volta** (a person, net rate GH₵350). On a booking they read Group transfer from Accra, Resort day pass with lunch and Volta cruise for the group |
| Rate card | From today for a year: transfer **GH₵2,500**, day pass **GH₵300**, cruise **GH₵367** |
| Booking | A **Team day-out** for **20** people, 40 days from today, booked from the site with your test email |

### 0. Book the team day-out · 5 min · guest
**Steps:** On the site, plan a **Team day-out** for 20 people 40 days from today and send the request with your test email. Note its code.

## A. Companies

### A1. Add a company · 3 min · backoffice
**Steps:** **Companies** → **Add a company**: the name, address, TIN "c001 234 5678" (lower case, with spaces) and billing email from the test data. **Add**.

**Expected:** The company's page opens. Details shows the name, the address on two lines if you typed two, TIN **C0012345678** (capitals, no spaces) and the billing email. Rate cards says there is none yet; Invoices says none yet.

### A2. The same name twice · 1 min · backoffice
**Steps:** **Companies** → **Add a company** named "TEST COMPANY LTD".

**Expected:** Not added: "TEST COMPANY LTD is already a company here."

### A3. A bad TIN · 1 min · backoffice
**Steps:** **Add a company** named "Bad TIN Co" with TIN "C00/1".

**Expected:** Not added; the message asks for a TIN of 6 to 20 capital letters, digits and dashes.

### A4. A member reads, without the billing email · 3 min · backoffice
**Steps:** Sign in as the member. Open **Companies** and the test company.

**Expected:** The list and the company show, with no **Add a company**, **Change** or **Add a card** buttons. Details has no billing email line.

### A5. Inactive · 2 min · backoffice
**Steps:** As the owner, add a company "Old Client Ltd", then **Change** → untick **Active** → **Save**.

**Expected:** It shows **Inactive** on its page and in the list. Section C's company list doesn't offer it.

### A6. A team allowance per person · 2 min · backoffice
**Steps:** On the test company, **Change** → **Team allowance per person, GH₵** 250 → **Save**. Then **Change** again, type 0.50 and **Save**.

**Expected:** After the first save, Details shows **Team allowance per person GH₵250.00**. The second isn't saved: "An allowance from 1 cedi to 1,000,000 cedis, or nothing". Clear the box and save to have none ("—").

## B. Rate cards

### B1. The lowest price beside each product · 3 min · backoffice
**Steps:** On the test company, **Add a card**. Add the three products from **Add a product**.

**Expected:** Each is offered with its guest price, or "no guest price yet · draft" for the seeds' drafts. The dates start today and end a year on, less a day. Under the cruise's price it says **lowest GH₵357.00**; the transfer and day pass say **no lowest until it has a rate**. Type **356** for the cruise and the field says **At least GH₵357.00**; **Save the card** stays off until it's 357 or more (356.99 too).

### B2. More than a year · 2 min · backoffice
**Steps:** Set the last day to a year and a day after the first.

**Expected:** The field says "A year at most: to …" with the last allowed day, and **Save the card** stays off.

### B3. Save it · 2 min · backoffice
**Steps:** Prices from the test data (2500, 300, 367), the dates back to a year, the note "Agreed with HR". **Save the card**. Then type "Agreed for the year" under **Why these prices?** and save again.

**Expected:** The first save says "Say why, in a few words" and nothing is saved. The second: "Rate card saved". The card shows today to a year on, **In force**, the note, and each product with **Their price** (GH₵2,500.00, GH₵300.00, GH₵367.00), the guest price, and **Lowest** (GH₵357.00 for the cruise). **Companies** shows "Rate card to" its last day.

### B4. One card at a time · 2 min · backoffice
**Steps:** **Add a card** starting on the first card's last day, ending six months later, with any one price and a reason.

**Expected:** Not saved: "It overlaps the card from … to …; one card at a time".

### B5. Taxes raise the lowest · 4 min · sysadmin
**Steps:** In System → Taxes switch on VAT, NHIL, GETFund and the tourism levy with TIN C0012345678 (a reason "test round"). Wait 15 seconds, then reload the test company. Switch them off again afterwards.

**Expected:** With taxes on, the cruise's **Lowest** is higher than GH₵357.00, since prices include taxes, and shows in red: the card's GH₵367 is now below it. Off again, it's GH₵357.00 and not red.

### B6. A new price asks why · 3 min · backoffice
**Steps:**
1. On the test company's card, **Change**. Change only the note to "Agreed with HR and Finance" and look for a reason box. **Save the card**.
2. **Change** again: the cruise from 367 to **370**. **Save the card** with the reason empty, then type "Test B6" and save.
3. Open **Price history** under the cards. Then put the cruise back to 367 with the reason "Back again".

**Expected:** 1: no box asks why, and it saves. 2: a box **Why do these prices change?** appears as soon as the price differs. The first save says "Say why these prices change" and saves nothing; the second saves. 3: the newest line has today's date and time, your name, “Test B6” and the card's days, and "Island cruise on the Volta: GH₵367 a person → GH₵370 a person"; the oldest starts "New card". The note isn't in it.

### B7. Without two-step sign-in · 2 min · backoffice
**Steps:** Turn two-step sign-in off in **Settings → Security**. On the card, change the cruise to **371** with a reason and save. Cancel, and turn two-step sign-in on again.

**Expected:** "Rate card not saved: Two-step sign-in required". The card still says GH₵367.00 and the price history has nothing new.

### B8. Two people at once · 3 min · backoffice
**Steps:** Open the test company in two browser tabs and press **Change** on the card in both. In the first, change the day pass to **301**, with a reason, and save. In the second, change it to **302**, with a reason, and save.

**Expected:** The first saves. The second says "Someone changed this card since you opened it. Reload the page and look again." After a reload the card says GH₵301.00. Put it back to 300.

### B9. A draft priced by something else · 5 min · backoffice
**Steps:**
1. In the Catalogue open **Group transfer from Accra**, a draft on the test company's card at GH₵2,500 a group. Change **Priced** to **Per person** and read what appears under Price. **Save** with the reason empty.
2. Type "Test B9" and **Save**.
3. Open the test company and its **Price history**.
4. Back on the product, change **Priced** to **Per group** with the reason "Back again" and save.

**Expected:** 1: "This also changes agreed prices with companies." and "`<test company>`: GH₵2,500 a group becomes GH₵2,500 a person". The save says "Say why the price changes" and saves nothing. 2: it saves. 3: the newest line has “Test B9”, the card's days and "Group transfer from Accra: GH₵2,500 a group → GH₵2,500 a person".

### B10. The unit changes while the page is open · 4 min · backoffice
**Steps:**
1. In Catalogue, use a draft product priced a group that is on no company's card. Open a company's page in one tab.
2. In another tab, change the draft's **Priced** to a person and save.
3. In the first tab, **Add a card**, add the draft at GH₵2,500 with dates and a reason, and save. Then reload the page and add it again.

**Expected:** 3: "Rate card not saved": "<the product> is now priced for a person, not a group. Reload the page and look at its price again.", and no card is added. After the reload the box says "GH₵ a person", and it saves

## C. A booking for a company

### C1. Name the company · 3 min · backoffice
**Steps:** Open the team day-out from section 0. On the **Company** card, **Name one** → the test company → **Save**.

**Expected:** The card names the company with its TIN and "their rate card starts the quote". "Old Client Ltd" (A5) was not offered. The history says **Company named**.

### C2. The quote starts at the card's prices · 3 min · backoffice
**Steps:** Look at the quote builder.

**Expected:** The transfer starts at **GH₵2,500.00** (1 group), the day pass at **GH₵6,000.00** (20 × 300) and the cruise at **GH₵7,340.00** (20 × 367). The total is **GH₵15,840.00**, deposit **GH₵7,920.00**.

### C3. Off the card needs a reason · 2 min · backoffice
**Steps:** Change the day pass to 6,500 and save the quote without a reason. Then put it back to 6,000 and save.

**Expected:** The first save asks why the day pass's price changed. Back at 6,000 it saves with no reason: **Quote saved**, GH₵15,840.00.

### C4. No company on an ended booking · 2 min · backoffice
**Steps:** Open any cancelled booking.

**Expected:** Its Company card offers no **Name one**.

### C5. The price you type stays · 3 min · backoffice
**Steps:** On a new Team day-out request for 20 people (test 0 again; no company), type **2500** for the transfer, **6000** for the day pass and **7345.50** for the cruise, pressing Tab after each. Don't save. Then press **+** once beside the cruise.

**Expected:** The boxes read 2,500, 6,000 and **7,345.5**, never 7,350. The total is **GH₵15,845.50** and the deposit **GH₵7,922.75**. **+** adds 10: 7,355.5.

## D. Invoices

### D1. None before a price · 2 min · backoffice
**Steps:** Book another team day-out (as in section 0), name the test company on it, and look at its Company card before quoting.

**Expected:** No **Issue the invoice** while it is a request.

### D2. Issue it · 2 min · backoffice
**Steps:** On the quoted booking from C3, type "PO 2027/114" in **Their purchase-order number** → **Issue the invoice**.

**Expected:** "Invoice INV-<year>-<number> issued". The Company card lists it, **Unpaid**, GH₵15,840.00, "Issued <today's date> · purchase order PO 2027/114". The history says **Invoice issued**.

### D3. The PDF · 3 min · backoffice
**Steps:** Tap the invoice's number.

**Expected:** A PDF downloads: Invoice and its number; **From** the seller (82Brands); **To** Test Company Ltd, TIN C0012345678, with its address; Purchase order PO 2027/114; the booking's code, Team day-out, its date and 20 guests; the three stops with GH₵2,500.00, GH₵6,000.00 and GH₵7,340.00; Total **15,840.00** and "Includes no taxes or levies"; Deposit 7,920.00 and Balance due by its date 7,920.00; "Left to pay: GHS 15,840.00"; and the booking's pay link. Nowhere the guest's name or the billing email.

### D4. The same again · 1 min · backoffice
**Steps:** **Issue it again** with the same PO.

**Expected:** Not issued: "Invoice … already says this."

### D5. The company is locked · 1 min · backoffice
**Steps:** On the Company card, look for **Change** and **None**.

**Expected:** They're gone; the card says "Void INV-… to change the company."

### D6. From the guest's page · 3 min · guest
**Steps:** Open the booking's guest link (**Copy their link** on the Guest card) on a phone. Go to **Pay**.

**Expected:** Under the payments, **Invoice INV-… (PDF)**. It downloads the same invoice. With a wrong token in the address, the booking page doesn't open.

### D7. The booking changes · 4 min · backoffice
**Steps:** On the booking, set the transfer to 2,700 with the reason "Bigger coach" and save the quote. **Issue it again** with the same PO.

**Expected:** A new invoice with the next number, GH₵16,040.00; the message says the old one is void. The old one shows **Void** with "Replaced: the booking changed." and, downloaded, starts "VOID … Replaced by" the new number.

### D8. Part paid · 5 min · guest
**Steps:** From the guest link, pay the deposit with Paystack's test card. Then reload the staff booking.

**Expected:** The invoice in force shows **Part paid** and **GH₵8,020.00 left to pay**; its PDF says "Received so far: GHS 8,020.00. Left to pay: GHS 8,020.00."

### D9. Void it · 2 min · backoffice
**Steps:** **Void it**, with the reason "Company asked for a new PO".

**Expected:** It shows **Void**; the Company card offers **Change** and **None** again, and **Issue the invoice**. The guest's Pay tab no longer offers an invoice.

### D10. A member's copy · 2 min · backoffice
**Steps:** As the member, open the booking and download an invoice.

**Expected:** The member sees the invoices and downloads them, with no **Issue**, **Void** or company buttons, and the PDF has no pay link.

### D11. A cancelled booking · 5 min · backoffice
**Steps:** On the second team day-out from D1, quote it (any prices), **Issue the invoice**, then **Cancel the booking** (nothing paid, so nothing goes back). Download its invoice.

**Expected:** The invoice shows **Booking ended**, with no amount left to pay. The PDF says "This booking has ended: nothing more is due on it." and has no pay link.

## E. Team trips

A team trip linked to the company (#614, D253). Three phones as in the groups plan's section L: **Phone A** (Ama, the organiser), **Phone B** (Kwame), **Phone C** (Esi), on an anniversary plan for 3 whose one stop costs GH₵411 a person (the trip GH₵1,233), with a team budget of GH₵300 a person typed as "Typed Name Co". The back office is Senchi Retreat's owner on a laptop; the test company has its team allowance of GH₵250 (A6). Expected results were worked out by running the code (`scripts/split-check.mjs`, `tests/unit/booking/corporate.test.ts` and the production build, 19 Dec 2026).

### E1. Link the team's booking · 4 min · sysadmin
**Steps:**
1. On Phone A book the plan (groups plan G1), but don't split it yet.
2. In the back office open the booking. On the **Company** card, **Name one** → the test company → **Save**.
3. On Phone B open **Who's coming**.

**Expected:** after 2: the card names the company. No "Team budget set" message: the plan had a budget. After 3: "Team budget: Test Company Ltd pays up to GH₵300 a person." and "The host linked this trip to Test Company Ltd's account, so its name is on the receipt and the invoice."

### E2. The organisers keep the allowance, not the name · 2 min · guest
**Steps:** On Phone A tap **Change the team budget**, change the amount to 300 again and **Save the budget**.

**Expected:** The form has no box for the company's name. The line still names Test Company Ltd and GH₵300 a person.

### E3. No split under an invoice for the whole trip · 4 min · backoffice
**Steps:**
1. On the booking's Company card, **Issue the invoice**.
2. On Phone A tap **Split it**, keep the budget choice and **See the shares**.
3. In the back office, **Void it** with the reason "The team splits it".

**Expected:** after 2: "The host has invoiced Test Company Ltd for the whole trip (INV-…). Ask them to void that invoice, then split it; they can then invoice the company's share." and no shares. After 3: the invoice is **Void**.

### E4. The split and the company's invoice · 5 min · sysadmin
**Steps:**
1. On Phone A tap **Split it**, keep "Test Company Ltd pays up to GH₵300 each; …", **See the shares** and **Split it like this**.
2. In the back office, **Issue the invoice** and download it.

**Expected:** after 1: Test Company Ltd GH₵1,011, Kwame GH₵111, Esi GH₵111. After 2: the Company card's invoice says "The company's share of the team trip", **Unpaid**, GH₵1,011.00. The PDF names Test Company Ltd and says "Test Company Ltd's share of the team's trip. … those are not on this invoice.", with two lines: "Team allowances, GHS 300.00 each" (3 people) **900.00** and "Beyond the allowances" **111.00**, Total **1,011.00**, and "Due in full by <the split's deadline>."

### E5. Only the company's payments pay it · 8 min · sysadmin
**Steps:**
1. On Phone B and Phone C pay each GH₵111 share (test card or test mobile money).
2. Look at the invoice on the Company card.
3. Open the invoice's pay link (owner's download) or tap **Pay my share** on Phone A, and pay GH₵1,011.00.

**Expected:** after 2: still **Unpaid**, GH₵1,011.00 left. After 3: **Paid**; the PDF says "Paid in full. Thank you." The company's receipt (Phone A's email) says "Paid by: Test Company Ltd, for the team."

### E6. The company's trips · 2 min · backoffice
**Steps:** Open the test company's page.

**Expected:** **Trips** lists the booking with "team share", its total **GH₵1,233.00** and **They paid GH₵1,011.00**, not the team's GH₵222.00.

### E7. A plan with no budget takes the company's allowance · 4 min · sysadmin
**Steps:**
1. Make a new plan for 2 (Phone A and Phone B) with no team budget and book it.
2. In the back office, name the test company on its booking.
3. On Phone B open **Who's coming**.
4. In the back office, set the Company card to **None**.

**Expected:** after 2: "Team budget set: Test Company Ltd's allowance per person is now the trip's team budget. The organisers can change it." After 3: "Team budget: Test Company Ltd pays up to GH₵250 a person." After 4: the line keeps GH₵250 a person, without the line about the host linking the trip.

### E8. A covered share makes the invoice out of date · 6 min · sysadmin
**Steps:**
1. Repeat E1 to E4 on a new plan, up to issuing the company's invoice (GH₵1,011.00), with nothing paid.
2. On Phone A, cover Esi's share (groups plan K).
3. Look at the invoice on the Company card and download it.
4. **Issue it again**.

**Expected:** after 3: under the invoice, "Out of date: the company's share is now GH₵1,122.00. Issue it again.", **Unpaid**; the PDF says "Out of date: the company's share is now GHS 1,122.00. Ask for the new invoice." and never "Paid in full". After 4: a new invoice for GH₵1,122.00; the old one is **Void**, replaced by it.

### E9. A booking split per person gets no company invoice · 4 min · sysadmin
**Steps:**
1. Book a new plan for 2, link it to the test company (E1), and on Phone A split it with **Equal shares**.
2. On the Company card, **Issue the invoice**.

**Expected:** "The group split this booking between them and each pays their own share, so there is no company invoice. Only a split by a team budget leaves the company a share to invoice."

## F. Credit

Paying after the trip on credit terms (#583, D254). Signed in as Josh (a sys-admin with two-step sign-in on) for the sys-admin tests, and as Senchi Retreat's owner, with two-step sign-in, for confirming on credit. The booking is the team day-out from section 0, quoted at the card's prices (GH₵15,840.00, C2). Expected results were worked out by running the code (`scripts/credit-check.mjs`, `tests/unit/booking/credit.test.ts` and the production build, 19 Dec 2026).

### F1. Only 82Brands grants credit · 2 min · backoffice
**Steps:** As Senchi Retreat's owner (not a sys-admin), open the test company.

**Expected:** A **Credit** card says "No credit: the company pays the deposit and balance through the booking's link. Only 82Brands grants credit." There's no **Set terms** button.

### F2. Set the terms · 3 min · sysadmin
**Steps:** As Josh, open the test company → **Credit** → **Set terms**: net days 61, limit 20000 → **Save**. Then net days 30 → **Save**.

**Expected:** The first isn't saved: "Net days from 1 to 60 after the trip". The second shows **Terms** "30 days after the trip, up to GH₵20,000.00", **Owed now** GH₵0.00, **Credit left** GH₵20,000.00.

### F3. Not before the invoice · 2 min · backoffice
**Steps:** As the owner, open the quoted team day-out (section 0, quoted as in C2) with no invoice in force (void it if D2 issued one).

**Expected:** The Company card says "Credit: 30 days after the trip; GH₵20,000.00 left." and "Issue the invoice first: the company pays against it." No **Confirm on credit**.

### F4. Confirm on credit · 4 min · backoffice
**Steps:** **Issue the invoice**, then **Confirm on credit**. Read the window, tick "Test Company Ltd has agreed to pay this by …" and tap **Confirm on credit**. Download the invoice.

**Expected:** The window says the company owes **GH₵15,840.00** by the trip's day plus 30 days, against the invoice's number. After confirming: **Confirmed on credit**, the booking is **Booked, balance to come**, and the Company card says "On credit · GH₵15,840.00 left, due by <that day>". The PDF says "On credit: due in full by <that day>." and no deposit. The history has **On credit** with the amount.

### F5. Over the credit left · 4 min · backoffice
**Steps:** Book and quote a second team day-out for the company at the same prices (section 0, then C2) and issue its invoice.

**Expected:** "It is more than the company's credit left (GH₵4,160.00 of GH₵20,000.00)." The company's **Credit** card: owed GH₵15,840.00, credit left GH₵4,160.00. Its **Trips** shows the first booking "on credit, due <day>".

### F6. Bank transfers · 6 min · sysadmin
**Steps:** As Josh, on the first booking's Company card: record GH₵15,841, today, "GCB FT1", ticked; then GH₵5,000, today, "GCB FT1", ticked; then download the invoice; then the rest, GH₵10,840, "GCB FT2".

**Expected:** The first: "That is more than is left to pay (GH₵15,840.00)." The second: **Transfer recorded**, "GH₵10,840.00 is left to pay."; the transfer is listed; the invoice shows **Part paid**, "Received so far: GHS 5,000.00". The third: "The booking is paid in full." and the booking is **Paid**. As the owner, there's no form to record a transfer.

### F7. Reverse a transfer · 3 min · sysadmin
**Steps:** As Josh, **Reverse** the GH₵5,000 transfer with the reason "Recorded on the wrong booking".

**Expected:** It is crossed out with "Reversed: Recorded on the wrong booking"; the card says GH₵5,000.00 left; the booking is back to **Booked, balance to come**. Paying the GH₵5,000 by the invoice's link makes it **Paid** again.

### F8. Overdue · 3 min · sysadmin
**Steps:** In staging's Supabase table editor, on a booking on credit with money left, set `on_date` to two days ago and `credit_due_on` and `balance_due_date` to yesterday, as if the trip had happened. Open Today, the booking and the company.

**Expected:** Today lists it under balances, late ("was due <day>"). The Company card and the company's **Credit** card say **Overdue**. Another booking for the company can't go on credit: "This company has a booking on credit that is overdue. No more credit until it is paid."

### F9. What a booking on credit can't do · 3 min · backoffice
**Steps:** On a booking on credit (F4), tap **Change the date** and pick another day; then on the Company card try **Change** or **None**; then quote a second booking, issue its invoice, change a stop's price and send the quote again, and tap **Confirm on credit**.

**Expected:** The move: "This booking is on credit with its company, so its day can't change here. Cancel it and book the new day, or ask 82Brands." The company: "This booking is on credit with its company, so the company can't change." The second booking: "The invoice in force says GH₵15,840.00, not the booking's GH₵…: issue it again first."

### F10. A reminder a week before · 5 min · sysadmin
**Steps:** With an address of your own that gets mail from staging (yours, on the allowlist) as the test company's billing email, take a booking on credit with money left. In staging's Supabase table editor set its `credit_due_on` and `balance_due_date` to 7 days from today and `on_credit_at` to yesterday. Wait two minutes (after 08:00 Ghana time). Then wait two more.

**Expected:** One email: "Invoice INV-… is due on <that day>", with what is left, the pay link and the PDF attached, and no guest's name. No second one. The Company card says "Reminder before the due day emailed <today>." and the history has **Company reminded**.

### F11. The day after · 3 min · sysadmin
**Steps:** On the same booking set `credit_due_on` and `balance_due_date` to yesterday. Wait two minutes. Then record the rest as a bank transfer (F6) and set the days 7 days ahead on another paid booking on credit.

**Expected:** One email: "Invoice INV-… was due on <yesterday>", saying the full payment isn't in yet. Nothing for the paid booking.

### F12. No billing email · 4 min · sysadmin
**Steps:** Take the billing email off the test company. On another booking on credit with money left, set the days as in F10 and wait two minutes. Open the booking.

**Expected:** No email. The Company card says "Reminder before the due day not sent: the company has no billing email." Add the address again: the reminder goes within the hour.

### F13. Put on credit late · 4 min · sysadmin
**Steps:** On another booking on credit with money left, set its due day (`credit_due_on` and `balance_due_date`) to 2 days from today and `on_credit_at` to yesterday, in staging's Supabase table editor. After 08:00, wait two minutes and open the booking.

**Expected:** "Reminder before the due day emailed <today>": less than a week was left, so the first goes as soon as it can, up to the day before the due day.

### F14. A refund on its way counts as owed · 6 min · sysadmin
**Steps:** On a booking on credit of GH₵15,840.00, pay GH₵5,000 by card: record a transfer of GH₵10,840.00, pay the rest by the invoice's link with Paystack's test card, then **Reverse** the transfer. In System → Payments, card 3, refund GH₵1,000 of the card payment. Before Paystack says it is paid back, open the booking, its invoice, the pay link and the company.

**Expected:** Each says the same: the Company card and the invoice GH₵11,840.00 left, the PDF "Received so far: GHS 4,000.00", the booking page's Pay asks for GH₵11,840.00, and the company's Trips says GH₵4,000.00 paid.

### F15. A refund on a Paid booking is owed again · 8 min · sysadmin
**Steps:** On a booking on credit that is **Paid**, with GH₵5,000 of it paid by card, refund GH₵1,000 of the card payment in System → Payments, card 3. Open the booking and its pay link. Pay what it asks with Paystack's test card.

**Expected:** The booking goes from Paid to confirmed at once, and the pay link asks for GH₵1,000.00. Once that is paid it is Paid again, and nothing is sent back.

## G. Emailing an invoice

Sending the invoice in force to the company's billing email (#584, D255), as Senchi Retreat's owner on staging, where messages aren't live: only the team's addresses (the allowlist and the super-admins) get mail. Expected results were worked out by running the code (`scripts/corporate-check.mjs`, `tests/unit/booking/corporate.test.ts` and the production build, 19 Dec 2026).

### G1. Email it to an address that isn't allowed · 3 min · backoffice
**Steps:** On the team day-out with an invoice in force (D2), under the invoice tap **Email it**, read the window, and tap **Send**.

**Expected:** The window says "INV-… for GH₵…, to hr@…, Test Company Ltd's billing email." (the address from section 0). After **Send**: **Held in the outbox**, "Messages aren't live here, so only the team's addresses get mail. It is in the history." The invoice says "Held in the outbox <today>", and the history has **Invoice emailed** with "result: held" and no address.

### G2. Not twice in 10 minutes · 1 min · backoffice
**Steps:** Tap **Email it** → **Send** again at once.

**Expected:** **Not sent**: "It was emailed (or held in the outbox) a minute ago. Wait 10 minutes between sends." (or "2 minutes ago", and so on).

### G3. To your own address · 4 min · backoffice
**Steps:** On the company's page, change the billing email to your own test address that is on staging's allowlist. Wait 10 minutes after G1, then **Email it** → **Send**, and open the email.

**Expected:** **Invoice emailed**, "Sent to <your address> with the PDF." The email's subject is "Invoice INV-… for SNCH-… from <seller>". It says "Hello Test Company Ltd,", the booking, the total and "Left to pay: GH₵…", has the pay link, and carries the invoice as a PDF named "Invoice INV-….pdf", the same as the download. The guest's name appears nowhere.

### G4. No billing email · 2 min · backoffice
**Steps:** Clear the company's billing email, then **Email it** on its invoice.

**Expected:** The window says the company has no billing email and links to its page; **Send** can't be tapped.

### G5. A member · 1 min · backoffice
**Steps:** As the member, open the booking.

**Expected:** No **Email it** under the invoice.

### G6. An invoice that no longer says the total · 3 min · backoffice
**Steps:** On a quoted booking with an invoice in force, change a stop's price and send the quote again (with a reason). Look under the invoice.

**Expected:** No **Email it** under it. **Issue it again**, and the new invoice can be emailed.

## H. A company's booking link

A company's own people booking at its prices through its link (#585, D256). The back office is Senchi Retreat's owner on a laptop; the booking side is a phone that has never opened the link. The test company has the rate card from section B (the cruise at GH₵367 a person). Use a day in the card's dates. Expected results were worked out by running the code (`scripts/company-link-check.mjs`, `tests/unit/booking/company-link.test.ts` and the production build, 19 Dec 2026).

### H1. Make the link · 2 min · backoffice
**Steps:** On the test company's page, **Booking link** → **Make a booking link**. Reload the page.

**Expected:** "Copy it now and send it to the company: it isn't shown again." with the link (…/c/ and 32 letters, digits, - and _) and **Copy the link**; "Live until <the card's last day>". After the reload, only "Live until …", **Make a new link** and **End the link**: the link itself isn't shown again.

### H2. Open it on a phone · 2 min · guest
**Steps:** Open the link on the phone.

**Expected:** "Your company's booking link", **Booking for Test Company Ltd**, "At its agreed prices", what it does ("… You pay as usual."), "This link works until <day>.", **Start planning**, and "Not booking for Test Company Ltd? Stop using this link".

### H3. The company's prices in the planner · 5 min · guest
**Steps:** Tap **Start planning**, plan a day for 2 with the Volta cruise and another stop not on the card, on a day in the card's dates.

**Expected:** Under the day: "Booking for Test Company Ltd: the total has its agreed prices for the stops it agreed, and the booking is in its name." The total has the cruise at GH₵734 for 2 (the card's GH₵367 a person) and the other stop at its usual price. The list of stops to swap or add shows the same prices (H8). An offer code doesn't come off. On a day after the card's last day: "… none of these stops has an agreed price that day, but the booking is in its name." 

### H4. Book it · 5 min · sysadmin
**Steps:** Book the day from H3 (booking is open to sys-admins before launch), then open it in the back office and the company's page.

**Expected:** The booking's Company card names Test Company Ltd; its total is the planner's. The company's **Trips** lists it.

### H5. A new link, and ending it · 4 min · backoffice
**Steps:** On the company's page, **Make a new link**. On the phone, plan again (the phone still keeps the first link). Then **End the link**, open the new link on another phone.

**Expected:** On the phone with the first link, the day is priced at the usual prices and the "Booking for" line is gone: the phone forgot the ended link. After **End the link**: "Link ended", and the new link's page says "This link has ended".

### H6. Stop using it · 2 min · guest
**Steps:** On a phone with a live link, open it and tap "Not booking for Test Company Ltd? Stop using this link", then plan a day.

**Expected:** The planner shows the usual prices and no "Booking for" line.

### H7. The link ends while booking · 4 min · sysadmin
**Steps:** On the phone, plan a day through a live link and open **Book**. In the back office, **End the link**. On the phone, fill in the form and book.

**Expected:** Not booked: "Your company's booking link has ended, so this is priced at the usual prices now: GH₵…. Check it and book again." with the new total; booking again books it at the usual prices, not in the company's name. Close the sheet instead of booking: the swap list shows usual prices too, with no mark.

### H8. The company's prices in the lists · 5 min · guest
**Steps:** The cruise must be **Published** in Senchi Retreat's catalogue (ask a sys-admin if it's a draft: drafts are never in these lists). On the phone with the live link, plan an **Anniversary or birthday** for 2 in the card's dates, tap an activity and look under **Or swap for**. Then open the ideas (Keep or skip) and tap **see them all as a list**. Then move the plan to a day after the card's last day and look at both again. Then tap "Stop using this link" on the link's page and look once more.

**Expected:** In the card's dates the cruise says "GH₵367 a person (your company's price)" in both places; a stop not on the card has its usual price and no mark. After the card's last day, and once the link is no longer used: the usual price, no mark. The total agrees with the list each time.

### H9. A stay on the card · 5 min · sysadmin
**Steps:** On the test company's page, add **F2** (GH₵704 a night) to the rate card at GH₵654, with a reason. On the phone with the link, plan a trip of 2 nights for 2 with another stay, and tap the stay.

**Expected:** Under "Other places that sleep all of you", F2 says "GH₵1,308 in all (with your company's prices)"; F3, not on the card, says "GH₵1,408 in all" with no mark. Choosing F2 puts GH₵1,308 in the total.

### H10. The weather changes a company's day · 15 min · sysadmin
**Steps:**
1. Do the weather plan's section 0 (steps 1 and 2) with the test cruise. On the test company's rate card add that cruise at the lowest price the page allows, with a reason. Note its **agreed price** and its **usual price** a person.
2. On the phone with the company's link, plan 2 nights for 2 with the cruise on the second day, and book it. Pay in full.
3. Make the cruise's weather bad, then the next day's good (weather plan, test 01, steps 3 and 4), and open **Keep <day> dry** on the booking page.
4. Take the cruise off the rate card, with a reason, and reload the booking page. Then put it back.

**Expected:** 2: the cruise is twice the agreed price. 3: the next day has no difference to pay. 4: the next day is dearer by twice the difference between the usual price and the agreed one. An indoor swap that isn't on the card is at its usual price both times.

## I. The bounds of companies and credit

The bounds of what each company and team trip can be given are settings in System → Bookings (#663, D273): a company's allowance and a team's budget, a rate card's length, credit's terms and limits. A change applies to the next save, never to what's already granted, and each can be lowered, or raised to a fixed most (#687, D289). Signed in as Josh (a sys-admin with two-step sign-in on). Expected results were worked out by running the code (`scripts/company-rules-check.mjs`, `tests/unit/booking/company-rules.test.ts` and the production build, 20 Dec 2026). Some tests set things up before I3 (I4's allowance, I6's credit, I7's budget). Put the defaults back at the end (I8).

### I1. See the bounds · 2 min · sysadmin
**Steps:** Open **System → Bookings** and scroll to **Companies and credit**.

**Expected:** Seven fields, as built: a company's allowance or a team's budget from **GH₵1** up to **GH₵1,000,000**; a rate card runs at most **12 months**; credit's longest terms **60 days**; a credit limit from **GH₵1** up to **GH₵1,000,000**; when a booking on credit is cancelled, **Finance invoices the charge and pays transfers back by hand**. The intro says a change applies the next time a company, card or budget is saved, and "Raise one only when a company asks for more".

### I2. Nothing past the most allowed · 3 min · sysadmin
**Steps:** On the card, set the rate card to **25** months and save with a reason. Then put it back to 12, set credit's longest terms to **121** days and save.

**Expected:** Neither saves. The first says "A rate card runs at most: a whole number from 1 month to 24 months."; the second "Credit's longest terms, after the trip: a whole number from 7 days to 120 days."

### I3. Tighten them · 4 min · sysadmin
**Steps:** Before this, give the test company a **Team allowance per person** of **10** (**Change** under Details) and save it. Then on the card set: allowance and budget from **GH₵50** up to **GH₵20,000**, rate card **6** months, credit **30** days, credit limit from **GH₵100** up to **GH₵100,000**. Save with the reason "Test I3".

**Expected:** The review lists the six changes and says "Companies, rate cards, credit terms and team budgets saved from now on follow them; those already saved keep theirs.". After saving, the history shows them with your name and "Test I3".

### I4. A company keeps what it was given · 3 min · backoffice
**Steps:** Wait 15 seconds. Open the test company. **Change** (Details): type a new address, leave the allowance at 10, and save. Then **Change** again, set the allowance to **20** and save. Then set it to **50** and save.

**Expected:** The allowance field's hint starts "GH₵50 to GH₵20,000." The new address saves with the allowance still **GH₵10.00**: it was granted before. 20 is refused: "An allowance from GH₵50 to GH₵20,000, or nothing". 50 saves: GH₵50.00.

### I5. A shorter rate card · 4 min · backoffice
**Steps:**
1. On the test company, open its rate card from section 0 (a year), change one price by a cedi, with a reason, and save.
2. Add a company **Bounds Test Ltd** (no allowance) and open it. Read the Rate cards card, then **Add a card** from today and look at the last day it fills in.
3. Change that last day to a year on less a day.

**Expected:** after 1: the price saves; the year's dates aren't flagged, as they were agreed before. After 2: the card says "…for up to 6 months"; the window says "A price per unit for each product agreed, for 6 months at most." and the last day filled in is 6 months on, less a day (from 20 Dec 2026: 19 Jun 2027). After 3: the field says "6 months at most: to <6 months on, less a day>" and the card can't be saved.

### I6. Credit inside the bounds · 3 min · sysadmin
**Steps:** Before I3, give the test company credit of **45** days and **20000** (F2's steps). After I3, open it → **Credit** → **Set terms**. Read the hints. Try net days **45**, limit **20000** → **Save**; then days **30**, limit **200000** → **Save**; then days **30**, limit **100000** → **Save**.

**Expected:** Until you save, the **Credit** card still shows 45 days and GH₵20,000.00: terms granted before are kept. The hints say "1 to 30" and "The most it may owe at once: GH₵100 to GH₵100,000". The first is refused: "Net days from 1 to 30 after the trip"; the second: "A credit limit from GH₵100 to GH₵100,000"; the third saves: 30 days after the trip, up to GH₵100,000.00.

### I7. A team's budget · 4 min · guest
**Steps:** Before I3, on a shared plan (as in E), as its organiser, tap **Change the team budget**, type **10** a person and **Save the budget**. After I3: open it again and save it unchanged; then type **15** and save; then **50** and save.

**Expected:** Saved unchanged at GH₵10: it was set before. 15 is refused: "The amount has to be from GH₵50 to GH₵20,000." 50 saves: GH₵50 a person.

### I8. Put the defaults back · 2 min · sysadmin
**Steps:** On the card, set each field back to I1's numbers (GH₵1, GH₵1,000,000, 12, 60, GH₵1, GH₵1,000,000) and save with a reason. Then take the test company's credit off (**No credit**) if F's tests come later.

**Expected:** Saved, with the history showing both changes. A company's allowance of GH₵10 saves again after 15 seconds.

### I9. Raise them · 6 min · sysadmin
**Steps:** On the card set: allowance and budget up to **GH₵10,000,000**, rate card **24** months, credit **120** days, credit limit up to **GH₵10,000,000**; save with the reason "Test I9". Wait 15 seconds. Add a new company, **Two Year Test Ltd** (the test company's own card would overlap), and on it set credit of **120** days and **1500000**, a team allowance of **2000000**, and add a rate card from 1 March 2027 to 28 February 2029, with a reason.

**Expected:** The review lists the four changes. Everything saves: 120 days after the trip, up to GH₵1,500,000.00; GH₵2,000,000 a person; the two-year card. The credit hint says "1 to 120".

### I10. Lowered again, it keeps what it has · 4 min · sysadmin
**Steps:** Set the four fields back to I1's numbers and save. Wait 15 seconds. On the same company change only its TIN and save; change only the two-year card's note and save; then try credit of **90** days.

**Expected:** The TIN and the note save, with the GH₵2,000,000, the two years and the 120 days as they were. The 90 days are refused: "Net days from 1 to 60 after the trip".

## J. Cancelling a booking on credit

What a company owes when a booking on credit is cancelled (#632, D287). As Josh, a sys-admin with two-step sign-in. Each test starts from a team day-out on credit at GH₵15,840.00 (F4) for the test company with net days 30. In staging's Supabase table editor, set the booking's `on_date` to 10 days from today and `credit_due_on` and `balance_due_date` to 40 days from today; its occasion's terms must give half back from 7 to 13 days before (the launch terms do). Expected results were worked out by running the code (`scripts/credit-cancel-check.mjs`, `tests/unit/booking/credit-cancel.test.ts` and the production build, 24 Dec 2026).

### J1. By hand, the default · 4 min · sysadmin
**Steps:** System → Bookings, **Companies and credit**: check **When a booking on credit is cancelled**. Open the booking, **Cancel the booking**, **The guest asked to cancel**, read the window, then confirm.

**Expected:** The setting says "Finance invoices the charge and pays transfers back by hand". The window: "Refund GH₵0.00 · kept GH₵0.00" and "On credit, settled by hand: the terms keep GH₵7,920.00. Finance invoices the GH₵7,920.00 not paid yet." After: **Cancelled**; the invoice says **Booking ended**; no new invoice.

### J2. Switch it on · 2 min · sysadmin
**Steps:** Set it to **Invoice the charge, and list what to pay back by bank**, with a reason.

**Expected:** Saved, with the change in its history. Refused without two-step sign-in or without a reason.

### J3. Nothing paid · 5 min · sysadmin
**Steps:** On a fresh booking, open the cancel window, read it, and confirm. Open the new invoice and the company's page.

**Expected:** The window: "The company is charged GH₵7,920.00", "A new invoice replaces the one for the trip: GH₵7,920.00 left to pay by <30 days from today>." After: the new invoice is **Unpaid**, GH₵7,920.00; the old one is **Void**, "Replaced: the booking was cancelled." The PDF has one line, **Cancellation charge**, the due day and the pay link. The company's **Credit** card owes GH₵7,920.00.

### J4. The company pays it · 6 min · guest
**Steps:** Record a bank transfer of GH₵2,000 on it (Josh). Open the booking's own link on a phone and pay with a Paystack test card.

**Expected:** The page says **Cancelled**, "Pay the cancellation charge by <day>", "The booking terms keep GH₵7,920; GH₵5,920 is left to pay." and **Pay the charge, GH₵5,920**, with no gift card. After paying: "The cancellation charge, GH₵7,920, is paid. Nothing more is due." The invoice is **Paid**; the booking is still **Cancelled**.

### J5. More came in than the charge · 6 min · sysadmin
**Steps:** On a fresh booking, record a transfer of GH₵10,000 and pay the other GH₵5,840 by the link. Cancel it as the guest asked.

**Expected:** The window: charged GH₵7,920.00, "paid from what is in", "GH₵5,840.00 goes back through Paystack." and "GH₵2,080.00 of its bank transfers is to be paid back from 82Brands' account." After: the refund starts, the charge's invoice is **Paid**, the Company card says "GH₵2,080.00 to pay back to Test Company Ltd by bank.", and System → Payments lists it under what needs you.

### J6. Record the payback · 4 min · sysadmin
**Steps:** On J5's card, type GH₵2,081 and record it; then GH₵2,080, today, "GCB OUT 1", ticked. Then **Reverse** it with a reason. Then record it again.

**Expected:** The first: "That is more than is to be paid back (GH₵2,080.00)." The second: **Payback recorded**, listed as "Paid back by bank GCB OUT 1" with −GH₵2,080.00. Reversed: GH₵2,080.00 to pay back again. The history has each step, and once it has all gone back System → Payments no longer lists it.

### J7. A full refund · 4 min · sysadmin
**Steps:** On a fresh booking with a transfer of GH₵5,000 recorded, cancel with **Full refund** and a reason. Record the GH₵5,000 paid back.

**Expected:** "Nothing is charged", "The trip's invoice becomes void." After: the invoice is **Void**, GH₵5,000.00 to pay back; once recorded, the booking is **Refunded**.

### J8. A host's owner · 3 min · backoffice
**Steps:** As Senchi Retreat's owner (not a sys-admin), open J5's booking before the payback is recorded.

**Expected:** The card says how much is to be paid back; there is no form to record it.

### J9. Put it back · 1 min · sysadmin
**Steps:** Set the setting back to **Finance invoices the charge and pays transfers back by hand**.

**Expected:** Saved. The bookings cancelled in J3 to J7 keep their charges and invoices.

### J10. A transfer that arrives late · 5 min · sysadmin
**Steps:** With the setting on, cancel a fresh booking as the guest asked, with nothing recorded. Then record a transfer of GH₵15,840 that reached the account the day before.

**Expected:** Recorded. The charge's invoice is **Paid**, and GH₵7,920.00 is to pay back by bank.

### J11. What Finance did by hand · 8 min · sysadmin
**Steps:** With the setting on **Finance invoices the charge and pays transfers back by hand**, record a transfer of GH₵10,000 on a fresh booking, note this month's **Takings** and **Refunds** in Reports, and cancel it as the guest asked. On its Company card, under **Paid back to the company**, record GH₵10,001; then GH₵2,080, today, "GCB OUT 2", ticked. Under **Received from the company** record GH₵7,921, then GH₵100, today, "GCB CHG 1", ticked. Open Reports.

**Expected:** The card says "On credit, settled by hand" and "Test Company Ltd has GH₵10,000.00 in by bank.", and never how much is owed. The first: "That is more than the company has in by bank (GH₵10,000.00)." The second is listed with −GH₵2,080.00. The third: "That is more than the trip had left to pay (GH₵7,920.00)."; the fourth is listed. Reports: Takings GH₵100.00 more than before the cancellation, Refunds GH₵2,080.00 more, and no Paystack fee on either. As Senchi Retreat's owner there are no forms.

### J12. The shares of a charge paid by bank · 8 min · sysadmin
**Steps:** With **When a booking on credit is cancelled** set to by hand, start from a fresh booking. The seeds' cruise has no supplier yet, so in staging's Supabase table editor give the booking's cruise line a `supplier_organization_id` (Dodi World's), `unit_net_pesewas` 35000 and `units` 20. Cancel the booking as the guest asked. On the Company card, under **Received from the company**, type GH₵7,920, today, "GCB CHG 2", and tick that you have seen it. Read the tick under it, leave it on, and record. Build the payout list on the Payouts page, and open the booking again. Tap **Take them off** and look at Payouts. Then **Put the shares on the payout list**, confirm, and build again.

**Expected:** **Put the partners' and host's shares on the payout list** is ticked, with "Dodi World: GH₵3,500.00" under it. Recorded: "The partners' and host's shares join the payout list when it is next built." After the build: Dodi World's payout has the cruise, "cancelled late, keeps 50%", GH₵3,500.00, and the card says "Shares of the charge: on PO-…". Taken off: it leaves the payout at once, and the card says these shares aren't on the list, with the button. In Reports, **Partners owed** is GH₵3,500.00 more in the trip's month once it is back

### J13. The tick starts off · 3 min · sysadmin
**Steps:** System → Bookings, **Companies and credit**: set the tick to **Off: tick it each time**, with a reason. Do J12 up to recording the transfer on a fresh booking, without touching the tick. Build the payout list. Set it back to **On**.

**Expected:** The tick starts empty. Recorded without it, no stop of the booking joins the list, and the card says these shares of the charge aren't on the payout list
