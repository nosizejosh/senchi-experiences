# Senchi test plan: gift cards and codes

Gift cards, friends' referral codes, affiliates' links and offer codes, every rule set in System → Gift cards and codes (#62, D170, D171). Run on staging (develop) with Paystack's test card or test mobile money. The amounts below were worked out by running the code with this test data (`scripts/gift-card-check.mjs`, `tests/unit/booking/codes.test.ts`).

## 0. Test data

| What | Value |
| --- | --- |
| Occasion | **Anniversary or birthday**: 30% deposit, the rest 7 days before |
| Product | **Test lake cruise**, supplied by a test partner: per person, **instant**, guest price **GH₵250**, net rate **GH₵200**, published, 10:00 daily, 60 places |
| Settings | Gift cards **on**: amounts GH₵300, GH₵500, GH₵1,000, GH₵2,000; GH₵200 to GH₵5,000; 12 months; refund 14 days; 30 days after a refund. Referral codes **on**: GH₵100 off from GH₵500, GH₵100 card, 10 a year, after the **first paid booking**. Affiliate links **on**: 10% of margin, GH₵50 off for the guest, 30 days, smallest payout GH₵50 |
| Affiliate | **Test Creator**, link name **test-creator** |
| Your phones | Two Ghana mobiles you hold: **phone A** (the guest who refers) and **phone B** (the friend), both on the staging allowlist to receive texts |

### 0. Set up the product, the settings and the affiliate · 20 min · sysadmin
**Steps:** Add the test partner and **Test lake cruise** as above in Senchi Retreat's Catalogue. With two-step sign-in on, open System → Gift cards and codes → **Settings**, set the values above, **Review and save** with the reason "test round". On **Affiliates**, **Add an affiliate**: Test Creator, link name test-creator, the general share, reason "test round".

## A. Buying a gift card

### A1. The buy page · 3 min · guest
**Steps:** Signed out, on a phone, open **/gift**.

**Expected:** "Give a day at the lake", amounts **GH₵300, GH₵500, GH₵1,000, GH₵2,000** and **Another amount**, fields for who it's for, from, a message and where to send it. Below: use it within **12 months**; it's not cash; a card not used at all can be refunded within **14 days**; keep the code safe.

### A2. An amount outside the range · 2 min · guest
**Steps:** Tap **Another amount**, type **150**, fill the rest and tap Pay.

**Expected:** "Choose a whole amount from GH₵200 to GH₵5,000." Nothing opens.

### A3. Buy a GH₵300 card · 6 min · guest
**Steps:** Choose **GH₵300**, for **Esi**, from your name, message "Happy birthday", send it to **phone A**. Pay with Paystack's test mobile money.

**Expected:** Back from Paystack, the card's page shows **GH₵300**, "For Esi, from …", "Happy birthday" and a code like **SNX-7K2Q-M4PA-9XRT** with **Copy code**; **GH₵300 left of GH₵300**, use by today's date next year. If it first says it's waiting for Paystack, it updates by itself within a minute.

### A4. The card arrives · 2 min · guest
**Steps:** Check phone A's texts.

**Expected:** One SMS: your gift card for Esi, **GHS 300.00**, the same code, the use-by date and the card's link. The link opens the same page. The page never shows phone A's number.

### A5. A changed link · 1 min · guest
**Steps:** Change the last two characters of the card page's address and open it.

**Expected:** A not-found page. No card.

## B. Paying with a gift card

### B1. Part of a deposit · 8 min · guest
**Steps:** Plan **Anniversary or birthday** with Test lake cruise for **6 people** about three weeks ahead and book (phone A's number). On the booking page, tap **Pay with a gift card**, type the A3 code in small letters with spaces instead of dashes, tap **Use it**.

**Expected:** "Your gift card paid **GH₵300**. **GH₵150** is still to pay now." The places stay held and the countdown keeps going; Pay now says **Pay GH₵150** (the rest of the GH₵450 deposit). In Pay: **Deposit by gift card · SNCH-…-GC  GH₵300**.

### B2. The rest by Paystack · 4 min · guest
**Steps:** Tap **Pay GH₵150** and pay with the test card.

**Expected:** The booking is confirmed. Paid **GH₵450** of **GH₵1,500**; the rest by the date 7 days before the trip.

### B3. An empty card · 2 min · guest
**Steps:** On the same booking, **Pay with a gift card** with the A3 code again.

**Expected:** "There's nothing left on that gift card." The card's page says **GH₵0 left of GH₵300** and lists **Paid · SNCH-…  GH₵300**.

### B4. A wrong code · 2 min · guest
**Steps:** Type **SNX-0000-0000-0000**.

**Expected:** "I can't find that gift card. Check the code and try again."

### B5. A card that covers the deposit · 8 min · guest
**Steps:** Buy a second **GH₵300** card (A3's steps). Book Test lake cruise for **1 person** about three weeks ahead and pay with it.

**Expected:** "Your gift card paid **GH₵75**. **GH₵225** is left on it for another time." The booking is confirmed straight away. The receipt says "Paid: GH₵75.00 by gift card ending …".

### B6. A gift card typed on the Book sheet · 6 min · guest
**Steps:** Buy another **GH₵300** card. Plan Test lake cruise for **1 person** about three weeks ahead. On the Book sheet, **Have an offer code?**, type the card's code and tap Apply, then book.

**Expected:** Under the box: "Gift card SNX-…(last four) noted: book, and it's ready to pay on your booking page." The price doesn't change. On the booking page the gift card field is already open with the code in it; **Use it** pays **GH₵75**.

### B7. The places run out after a card paid part · 20 min · guest
**Steps:** Buy a third **GH₵300** card. Book **6 people**, pay with the card (as B1), then wait 16 minutes without paying the rest.

**Expected:** The booking says the time ran out. The card's page shows **GH₵300 left of GH₵300** again, with **Refunded onto the card**.

## C. Refunds back onto the card

### C1. Cancelling a booking a card paid · 10 min · backoffice
**Steps:** As the host's owner (two-step sign-in), cancel the B5 booking for the guest (it is more than 14 days ahead).

**Expected:** The refund is **processed** at once (no wait for Paystack). The B5 card's page shows its balance up by the refund, and its use-by date at least 30 days away. The refund receipt says "back onto the gift card ending …" and "It is on the card now", not "a few working days".

## D. Gift cards in the back office

### D1. The list · 3 min · sysadmin
**Steps:** System → Gift cards and codes → **Gift cards**.

**Expected:** Sold this month, spent this month, still on cards, running out in 30 days; each card as **••••** and its last four characters, never the whole code or phone A's number.

### D2. Freeze and unfreeze · 5 min · sysadmin
**Steps:** **Freeze** the B5 card: try without a reason, then with "test" and the tick. On a booking, try to pay with it. Then **Unfreeze** it.

**Expected:** Freeze needs a reason and the tick. A frozen card: "That gift card is on hold." After unfreezing it pays again.

### D3. Refund an unused card to its buyer · 8 min · sysadmin
**Steps:** Buy a **GH₵200** card (Another amount). Within 14 days, **Refund to buyer** with a reason and the tick. Try the same on the A3 card.

**Expected:** The GH₵200 card shows **refunding**, then **refunded** once Paystack confirms; its code no longer pays. The A3 card (used) has no **Refund to buyer**.

## E. Friends' codes

### E1. A guest's own code · 5 min · guest
**Steps:** Pay the B2 booking in full (the balance). Wait up to an hour (the job runs at 20 past), then open its booking page → **Group**.

**Expected:** **Send a friend your code** with a code from phone A's guest's first name, like **AKO-7K2Q**; a friend gets **GH₵100** off a first trip of **GH₵500** or more, and you get a **GH₵100** gift card once they've been. **Share on WhatsApp** opens WhatsApp with the message; **Copy code** says Copied.

### E2. Not on your own phone · 3 min · guest
**Steps:** Plan 2 people on Test lake cruise, type the E1 code under the total, book with **phone A**.

**Expected:** The total shows **GH₵400** (GH₵500 less GH₵100). Booking with phone A is refused: "That's your own code: it's for friends you send it to." The price is without it.

### E3. A friend's first booking · 6 min · guest
**Steps:** Same plan, the E1 code, book with **phone B** and pay in full.

**Expected:** **GH₵400** booked; the booking page shows the code and **−GH₵100**.

### E4. Not for a friend's second booking · 3 min · guest
**Steps:** Book again with phone B and the same code.

**Expected:** "A friend's code is for a first booking with us." The price is without it.

## F. Affiliate links

### F1. The link takes money off · 4 min · guest
**Steps:** In a fresh private window, open **/?ref=test-creator**, plan 2 people on Test lake cruise and open the Book sheet.

**Expected:** The total is **GH₵450** with **Test Creator's link takes GH₵50 off.**, and no Remove button.

### F2. The booking is theirs · 5 min · guest
**Steps:** Book and pay in full.

**Expected:** The booking page shows **Your link's offer −GH₵50**. In the back office, the booking's source reads **affiliate**.

### F3. Another link · 3 min · guest
**Steps:** In a fresh private window, open **/?ref=someone-else**, plan the same day.

**Expected:** **GH₵500**: no money off.

## G. Affiliates and offer codes in the back office

### G1. What the affiliate earned · 5 min · sysadmin
**Steps:** After the F2 trip date has passed (or ask Claude to move it in the test database), wait for the job and open **Affiliates** → Test Creator → **Earnings**.

**Expected:** One booking: margin **GH₵41.22** (2 × GH₵50 kept, less GH₵50 off, less GH₵8.78 Paystack fee on GH₵450), share **GH₵4.12**, owed.

### G2. Less than the smallest payout carries · 3 min · sysadmin
**Steps:** **Mark paid** with a reference and the tick.

**Expected:** Refused: less than the smallest payout carries to next month.

### G3. A payout phone number is refused · 2 min · sysadmin
**Steps:** **Edit** Test Creator, put **0245550000** as the Paystack payout recipient, save with a reason.

**Expected:** Refused: Paystack's code (RCP_…), never a phone number.

### G4. Add an offer code · 5 min · sysadmin
**Steps:** **Offer codes** → **Add a code**: **TESTRUN**, "Test run", GH₵50 off Anniversary or birthday, 5 uses, on, reason "test". Then type **testrun** on the Book sheet for 2 people.

**Expected:** The list shows TESTRUN, **set here**. The Book sheet: **GH₵450**, "TESTRUN takes GH₵50 off. 5 left at this price."

### G5. Who an affiliate is, before and after they are paid · 6 min · sysadmin
**Steps:** **Affiliates** → **Add an affiliate**: Test Link, link name test-link, **A person**, reason "test". **Edit** it, choose a partner under **Who they are**, save with a reason. Then **Edit** an affiliate that has been paid (its row shows an amount paid; ask Claude to mark one paid in the test database if there is none).

**Expected:** Test Link saves with the partner; under **Who they are** it says anything they are owed goes to whoever you choose, once you give their own payout recipient. On the paid one **Who they are** is grey and says they have been paid, or a payment is on its way, so it can't change; its name and share still save.

### G6. Part of a trip refunded · 8 min · sysadmin
**Steps:** Repeat F1 and F2 with another phone. In System → Payments, card 3, refund **GH₵400** of it (over its two payments if the deposit was paid first). Once Paystack says it is paid back and the trip date has passed (or ask Claude to move it in the test database), wait for the job and open **Affiliates** → Test Creator → **Earnings**.

**Expected:** Paystack GH₵8.78, "for what was refunded GH₵36.64", margin **GH₵4.58**, "GH₵50.00 of the trip's GH₵450.00 was kept", share **GH₵0.45**. Do it again and refund all GH₵450, before the job runs: it earns nothing.

### G7. A friend's trip refunded in part · 8 min · sysadmin
**Steps:** As E3 with a new phone. Once the trip date has passed (or ask Claude to move it in the test database) and before the job at 20 past, refund **GH₵200** of its GH₵400. Wait for the job while the refund is on its way, then again once it is paid back.

**Expected:** Nothing while it is on its way. After it, phone A gets a gift card of **GH₵50.00**, not GH₵100.

### G8. A trip refunded in full beside an order in the flat · 10 min · sysadmin
**Steps:** Book a stay by Test Creator's link and pay for it. Order something in the flat and pay (in-stay plan). Refund every payment of the stay and none of the order. Once the refunds are paid back and the dates have passed, wait for the job.

**Expected:** Test Creator's **Earnings** has no line for it, though the order was kept.

## H. Settings

### H1. Without two-step sign-in · 3 min · sysadmin
**Steps:** As a sys-admin without two-step sign-in, change any setting and save.

**Expected:** Refused: two-step sign-in is needed. Nothing changes.

### H2. Out of bounds · 3 min · sysadmin
**Steps:** Set the largest card to **2,000,000** and save with a reason.

**Expected:** Refused, naming **giftCards.maxPesewas: Between GH₵50 and GH₵20,000**.

### H3. Review, reason and history · 4 min · sysadmin
**Steps:** Change the friend's money off to **GH₵150**, **Review and save**, try with no reason, then with "test round".

**Expected:** The review lists **referral.friendOffPesewas: 10000 → 15000**; Save stays off until a reason is typed. After saving, the **History** shows the change, who and why. A booking already made with a friend's code keeps GH₵100 off.

### H4. Two people saving at once · 4 min · sysadmin
**Steps:** Open Settings in two tabs. Save a change in the first, then a different change in the second.

**Expected:** The second is refused: someone saved since you opened them.

### H5. What a part refund does · 4 min · sysadmin
**Steps:** In **Settings**, under **Affiliates**, choose **Their share stays whole** for "When part of the trip is refunded", **Review and save** with a reason. Make G6's booking again and refund GH₵400 of it. Set it back after.

**Expected:** The review lists **affiliate.partRefund: in_proportion → whole**. The new booking earns **GH₵4.12**, as if nothing went back; one made before the change still falls.

### H6. A friend's reward set to stay whole · 6 min · sysadmin
**Steps:** In **Settings**, under **Referral codes**, choose **The gift card stays whole** for "When part of the trip is refunded", **Review and save** with a reason. Do G7 again with a new phone, then set it back.

**Expected:** Phone A gets the whole **GH₵100.00**, as the booking keeps the rule it was made under, even if you set it back before the trip.

## I. Monthly totals for Finance

Gift cards by month (#538, D227). Run in a month where you've done sections B to D. `scripts/gift-card-check.mjs` checks every figure against cards with known movements, including one that expires.

### I1. This month · 3 min · sysadmin
**Steps:** System → Gift cards and codes → **Gift cards**, scroll to **Monthly totals for Finance**.

**Expected:** This month's row: **Cards sold** and **Sold** match the cards you bought in section B; **Spent** matches what cards paid on bookings; **Refunded back** what went back onto a card from a cancelled booking; **Refunded to buyers** any card refunded to its buyer; **Held at month end** matches **Still on cards** at the top of the tab. No month is marked **check**.

### I2. The CSV · 2 min · sysadmin
**Steps:** **CSV**, and open it.

**Expected:** One row per month in the range, amounts in cedis, the same figures as the table, `yes` in `adds_up`, and Paystack's fee on the cards sold in the last column (`paystack_fees_est_ghs`): 1.95% of `sold_ghs`. No card code, buyer, email or phone anywhere.

### I3. Not for a host · 2 min · backoffice
**Steps:** Signed in as a host owner, open `/api/admin/gift-cards/monthly?from=2027-01&to=2027-01` in the browser.

**Expected:** Refused (403).


## J. Founding guests

Invitations for the first weeks: 25% off the host's own rooms, one booking each (#65, D315). `scripts/founding-check.mjs` checks the money and the cap. Use F2, a flat for two (a Senchi test listing: GH₵704 a night, Sunday to Thursday). **W** is a free Monday at least three weeks away.

### J1. It needs a first night · 3 min · sysadmin
**Steps:** System → Gift cards and codes → **Settings** → **Founding guests**: turn on **Accept founding guest codes**, **Review and save** with the reason "test round". Then set **First night** to the Saturday before W and **Stays, at most** to 2, and save again.

**Expected:** The first save is refused: choose the first night before turning it on. The second saves.

### J2. Never for a review · 2 min · sysadmin
**Steps:** Change **What we ask in return** to "An honest Google review." and save.

**Expected:** Refused: don't ask for a review in return for money off.

### J3. Make invitations · 3 min · sysadmin
**Steps:** **Founding guests** tab → **Make invitations**, 3, reason "test round".

**Expected:** Three codes starting **FOUND** to copy. The list shows them as **not used**, and **Founding stays taken** is 0 of 2. They aren't on the Offer codes tab.

### J4. A quarter off the room, nothing else · 6 min · sysadmin
**Steps:** Plan A stay at Senchi for 2 people from W, 2 nights, with F2 alone. On the Book sheet, type the first code in small letters.

**Expected:** GH₵1,408.00, less **GH₵352.00**, total **GH₵1,056.00**, and "In return:" with what we ask. Add a boat trip or a meal: the code still takes GH₵352.00 off.

### J5. Outside its weeks, and with no room · 4 min · sysadmin
**Steps:** Type the code on a trip from the Monday before the first night. Then on a day out with no stay.

**Expected:** The first says which dates it is for. The second: "That code takes money off one of our own rooms, and there isn't one on this trip." The price is without it both times.

### J6. One booking each · 6 min · sysadmin
**Steps:** Book J4's trip and pay. Open the booking page. Then try the same code on another date.

**Expected:** The booking page shows the code, GH₵352.00 off and "As a founding guest:" with what we ask. The second time, the code has been used up. On the Founding guests tab the code is **used by** the booking's code, and 1 of 2 stays are taken.

### J7. The cap · 6 min · sysadmin
**Steps:** Book another trip in the weeks with the second code. Then try the third code.

**Expected:** The second books. The third has been used up, though nobody used it: 2 of 2 stays are taken.

### J8. Turn one off · 2 min · sysadmin
**Steps:** Set **Stays, at most** to 24 and save. **Turn off** the third code with a reason, then type it on a trip.

**Expected:** "That code isn't one I know." Turn it on again and it works.
