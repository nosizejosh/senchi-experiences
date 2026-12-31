# Senchi test plan: partner logins

Partners sign in, answer the stops they're asked to confirm, and see their trips and money (#64, D168, D169). Run on staging (develop). The amounts below were worked out by running the code with this test data (`scripts/partner-portal-check.mjs`).

## 0. Test data

| What | Value |
| --- | --- |
| Partner | **Test Partner Kitchen**, kind partner, with an **owner** and a **member** you can sign in as |
| Business WhatsApp number | a phone you hold, in +233 form; on the staging allowlist to receive the SMS, off it to see it held |
| Product | **Test riverside lunch**, supplied by Test Partner Kitchen: per person, **on request**, net rate **GH₵200**, guest price **GH₵250**, published, 12:30 daily, 20 places |

### 0. Make the partner and its product · 20 min · sysadmin
**Steps:** System → Organisations → add **Test Partner Kitchen** as a partner and invite the owner and the member (accept both, set passwords). In Senchi Retreat's Catalogue, link it as a partner (net rate basis), set its business WhatsApp number, and add the product above. Sign in as the partner's owner on a phone and as yourself on a laptop.

## A. Being told, and seeing the ask

### A1. Book and pay a stop the partner must confirm · 6 min · guest
**Steps:** Signed out, in another browser, plan an occasion with Test riverside lunch for **3 people** about two weeks ahead, book, and pay the deposit with Paystack's test card.

**Expected:** The booking page says it's waiting for the partner.

### A2. The ask on the partner's Home · 4 min · backoffice
**Steps:** Within two minutes, open the partner's Home on the phone.

**Expected:** **1 booking to answer**. The card shows **Answer by HH:MM today** (4 hours after payment if that's by 20:00, otherwise **10:00 tomorrow**) and the time left, **Test riverside lunch**, the day, **12:30 · 3 people**, **You're paid GH₵600**, and **3 × GH₵200. Sold on request. Booking SNCH-…**. No guest name, phone or email anywhere, and no GH₵250.

### A3. The partner's email · 3 min · backoffice
**Steps:** Open the owner's inbox (their address must be on the staging allowlist).

**Expected:** One email, subject **Please answer by … : Test riverside lunch, … (SNCH-…)**: the guest has paid, **You're paid GH₵600.00**, the deadline, a link to the partner's **To answer** page, and that no answer counts as no. No guest details.

### A4. The notice's line names no address · 3 min · sysadmin
**Steps:** System → Activity, pull the story of the booking code.

**Expected:** One **partner.ask_told** row; email and sms each **sent**, **held** or **no_address**; no email address or phone number in the row.

### A5. The partner is told once · 3 min · sysadmin
**Steps:** Wait two more minutes and search again.

**Expected:** Still one **partner.ask_told** row.

### A6. A member sees the ask without buttons · 3 min · backoffice
**Steps:** Sign in on the phone as the partner's **member**.

**Expected:** The same card with no Yes or No, and a note that only owners and admins can answer.

### A7. The countdown · 4 min · backoffice
**Steps:** Leave Home open for two minutes.

**Expected:** The time left goes down without reloading; under 2 hours the card turns amber.

### A8. After the time is up · 10 min · sysadmin
**Steps:** Leave one ask unanswered until its deadline.

**Expected:** At the deadline Yes and No go and the card says the time ran out, so this counts as no. Within a minute it leaves Home, the booking is cancelled and the guest refunded, and Trips shows **No answer in time**.

## B. Saying yes

### B1. Yes confirms · 3 min · backoffice
**Steps:** As the owner, tap **Yes, we can**.

**Expected:** A green **Booked. Thank you.** naming the lunch, the day, 3 people and **GH₵600.00 goes on your payout the Monday after**, and that the guest's booking page shows it confirmed. The card leaves; the heading says **Nothing to answer**.

### B2. Confirmed in the back office · 2 min · backoffice
**Steps:** On the laptop, open the booking in Senchi's back office.

**Expected:** Confirmed (paid, if it was paid in full); the history shows the yes.

### B3. Confirmed for the guest · 2 min · guest
**Steps:** Open the guest's booking page.

**Expected:** Confirmed.

### B4. A second yes in another tab · 5 min · backoffice
**Steps:** Book and pay another one, open the partner's Home in two tabs, tap Yes in the first, then in the second.

**Expected:** The second says the stop was already answered, and the card leaves.

## C. Saying no

### C1. The No sheet · 4 min · backoffice
**Steps:** Book and pay another one (2 people). On the partner's phone tap **No, we can't**.

**Expected:** A sheet **Say no to Test riverside lunch on …?** with four reasons (We're full that day, We're closed that day, Too many people, Something else), the first chosen, and a red warning that the guest's whole booking is cancelled and every cedi refunded, and it can't be taken back.

### C2. Keep it · 1 min · backoffice
**Steps:** Tap **Keep it, go back**.

**Expected:** The sheet closes; the card is still there.

### C3. No with a reason · 3 min · backoffice
**Steps:** Tap **No, we can't**, pick **We're closed that day**, tap **Yes, say no**.

**Expected:** A message that the booking is cancelled and refunded; the card leaves. No two-step sign-in is asked.

### C4. Cancelled and refunded, the reason kept · 4 min · sysadmin
**Steps:** On the laptop, open the booking, and System → Activity for its code.

**Expected:** Cancelled, partner said no; a refund of the whole deposit started. **booking.line_declined** names **by partner** and **reason closed**.

### C5. The guest's side · 2 min · guest
**Steps:** Open the guest's booking page.

**Expected:** Cancelled and refunded in full.

## D. Before payment, and staff answering first

### D1. An unpaid booking is not shown · 4 min · backoffice
**Steps:** As a guest, book another one and don't pay.

**Expected:** Nothing new on the partner's Home or in Trips.

### D2. Staff answer first · 5 min · backoffice
**Steps:** Pay it. Before the partner answers, on the laptop open the booking and tap **Partner said yes**.

**Expected:** Within a minute the card leaves the partner's Home without a reload; Trips shows **You said yes**.

### D3. An unpaid booking cancelled for the guest · 5 min · sysadmin
**Steps:** Book another one, don't pay, and cancel it in the back office at the guest's request.

**Expected:** It never shows on the partner's Home or in Trips, not even as cancelled.

## E. Trips

### E1. Coming up · 4 min · backoffice
**Steps:** Partner → **Trips**, **Coming up**.

**Expected:** Stops by day, each with time, name, people, what they're paid and the booking code, and a badge: **You said yes** (B1, D2), **You said no** (C3). The unpaid one from D1 isn't there.

### E2. Past · 2 min · backoffice
**Steps:** Tap **Past**.

**Expected:** Nothing yet, or past trips newest first.

### E3. No guest details · 1 min · backoffice
**Steps:** Read the whole page.

**Expected:** No guest names or numbers anywhere.

## F. Your money

### F1. Owed after the Monday list · 5 min · sysadmin
**Steps:** After the B1 lunch day has passed, Payouts → **Build the list now**, then open the partner's **Your money**.

**Expected:** **Owed to you now GH₵600** with the payout code and its stops.

### F2. A paid payout · 4 min · sysadmin
**Steps:** As Senchi's owner, mark that payout paid with a reference.

**Expected:** On Your money it moves under **Paid** with the date, GH₵600, the code and the reference.

### F3. The statement · 4 min · backoffice
**Steps:** Under **Monthly statements**, tap **PDF**, then **CSV**, for that month.

**Expected:** Both download, listing the booking code, the stop, 3, GH₵200, the amount and the payout, and no guest details.

### F4. A partner that is also an affiliate · 10 min · sysadmin
**Steps:** In System → Gift cards and codes → Affiliates, make **Test Partner Kitchen** the partner organisation of an affiliate. Complete a booking made through that affiliate's link. Open the partner's **Your money**. Then, after the booking's month has ended and only if the affiliate's earnings that month are at least the smallest monthly payout (GH₵50, D171), build the Payouts list, pay the affiliate's payout with a reference, and open **Your money** again.

**Expected:** Below the partner's own figures, **Owed to you as an affiliate** and **Paid as an affiliate** sit apart from the partner payouts. In the booking's month, the line for what is earned but not on a payout yet shows the booking's earning, and nothing is paid yet. After the payout is paid, **Paid as an affiliate** shows it with its date, amount and reference. **Affiliate statements** lists each month and host with PDF and CSV, naming booking codes only and no guest. The partner's own **Owed to you now** and statements do not change. A partner that is no affiliate sees none of this.

### F5. An affiliate's earnings paid by hand · 5 min · sysadmin
**Steps:**
1. With F4's affiliate and nothing left under "more earned" from an ended month, complete another booking through its link this month, worth at least the smallest monthly payout (GH₵50). In System → Gift cards and codes → Affiliates, note how many bookings and how much it is owed, then mark it paid with the reference HAND1.
2. Open the partner's **Your money**.

**Expected:** **Paid as an affiliate** has a row with today's date, the amount sent, at the top of the list, "Paid by hand, not on a payout · 1 booking, ref HAND1" (this pays everything owed that is not on a payout, so if System showed more bookings, that number) and a **Paid** badge (with withholding tax on: also what was due and the tax). The line for what is earned but not on a payout yet no longer counts it, and "No affiliate payouts paid yet." is gone.

### F6. Home counts what is owed as an affiliate · 4 min · sysadmin
**Steps:** Build the Payouts list so that both a stop of Test Partner Kitchen's and its affiliate's earnings from an ended month are on payouts, unpaid. Open the partner's **Home**, then **Your money**.

**Expected:** Home's **Owed to you, not paid yet** is the two together, with "GH₵… for your stops, GH₵… as an affiliate" under it. Your money shows the same two amounts apart. With only the affiliate payout open, the second line says "All as an affiliate". A partner that is no affiliate sees one figure and no second line.

## G. Access and layout

### G1. A partner can't open a host's pages · 2 min · sysadmin
**Steps:** Signed in as the partner's owner, open `/admin/senchi`.

**Expected:** Refused.

### G2. Another partner's address · 3 min · sysadmin
**Steps:** As a member of another partner, open `/api/partner/test-partner-kitchen/home`.

**Expected:** 403.

### G3. Phone and laptop · 5 min · backoffice
**Steps:** Open Home, Trips and Your money on a phone (390 wide) and a laptop.

**Expected:** Deep lagoon colours (partner mode); the menu shows Home, Trips, Your money, Settings; nothing cut off or overlapping.

## H. Where we pay you

Payouts must be on (`NUXT_PAYOUTS_ENABLED=true` on staging, with Paystack's test key). Sign in as the partner's owner from section 0.

### H1. Two-step sign-in first · 3 min · backoffice
**Steps:** Open **Your money** with two-step sign-in off.

**Expected:** **Where we pay you** says to turn on two-step sign-in first, with a link to Settings, Security. There's no **Set it up** or **Change** button.

### H2. Set it up · 4 min · backoffice
**Steps:** Turn two-step sign-in on, go back to **Your money**, tap **Set it up**. Type a name, pick MTN and type a Paystack test number. Save.

**Expected:** The card shows "MTN •••" and the number's last three digits. It doesn't say you have to wait.

### H3. A number that isn't a Ghana mobile · 2 min · backoffice
**Steps:** Tap **Change** and type `030 212 3456`.

**Expected:** "A Ghana number, like 024 123 4567" under the box, and **Save** stays grey.

### H4. Change it: a day's wait and an email · 5 min · backoffice
**Steps:** Change it to another network and number, and save.

**Expected:** The new last three digits, and "Changed. We can pay it from" with this time tomorrow. Each owner and admin whose address is on staging's allowlist gets an email headed "Your payout account was changed", with the last three digits and never the whole number.

### H5. Pay now waits · 3 min · sysadmin
**Steps:** The partner needs something owed: book and pay one of its stops for tomorrow, and come back the day after. Change the account again (H4), then as a sys-admin tap **Build the list now** on the host's Payouts and **Pay now** on this partner's payout.

**Expected:** It isn't sent. The message says the partner changed its payout account and from when it can be paid.

### H6. A member can't change it · 2 min · backoffice
**Steps:** Open **Your money** as a member of the partner.

**Expected:** The last three digits show, with "Your owners and admins can change this" and no button.

## I. Your own days, times and closed dates

Sign in as Test Partner Kitchen's owner, with **Test riverside lunch** from section 0 (12:30 daily, 20 places). Before you start, book it for 2 people on a Sunday about three weeks ahead, and pay. Use the Saturday before that Sunday too.

### I1. Open Days and times · 2 min · backoffice
**Steps:** On a phone, **Your experiences** → **Days and times** beside Test riverside lunch.

**Expected:** Every day is ticked, start times say 12:30, and "20 guests each time; your host sets this." Under **Already booked**, the Sunday at 12:30 with 2 guests, and no guest's name. **Save days and times** is grey.

### I2. Change them · 5 min · backoffice
**Steps:** Untick Sunday, change the times to `12:30, 14:30`, and save.

**Expected:** "Saved. Guests see it now", and "1 departure already booked stays as booked. Senchi Retreat has been told."

### I3. Guests see it at once · 4 min · guest
**Steps:** Signed out, plan a day with the lunch for that Saturday, then for a Sunday with nobody booked.

**Expected:** Saturday offers 12:30 and 14:30. Sunday says it's closed.

### I4. The booking hasn't moved · 3 min · guest
**Steps:** Open the Sunday booking's page.

**Expected:** The same day, 12:30, the same price and the same status.

### I5. The host is told · 3 min · backoffice
**Steps:** Open the inbox of Senchi Retreat's owner (on the staging allowlist).

**Expected:** One email from the partner's name: "new days or times for Test riverside lunch", what it was before and is now, the Sunday still booked with 2, and a link to the product. No guest details.

### I6. A second set of days · 4 min · backoffice
**Steps:** **Other days at other times**. In set 2 tick Saturday and type `18:00`. Save. Untick Saturday there, tick Sunday instead, and save.

**Expected:** The first save is refused: "Saturday is in two sets of days. Keep it in one." The second saves, and set 2 says 20 guests each time.

### I7. What isn't taken · 4 min · backoffice
**Steps:** Try each and save: a time of `6 o'clock`; no start times; no days in a set.

**Expected:** "…isn't a time. Write it like 09:30."; "Give at least one start time, like 09:00."; "Choose at least one day in each set, or take the set off." With one set left there's no **Take this set off**. **Undo** puts back what was saved.

### I8. Close a day and a run of days · 5 min · backoffice
**Steps:** Close one day next month. Then close three days in a row. Then the first day again.

**Expected:** Four dates listed, each with **Open again**. The last says "Already closed." The host gets one email for each close, not one a day. Guests can't plan those days.

### I9. Close a day somebody booked · 4 min · backoffice
**Steps:** Close the booked Sunday.

**Expected:** It closes, and says 1 departure already booked stays as booked. The booking's page hasn't changed, and the Sunday is still under **Already booked**.

### I10. Open one again · 3 min · backoffice
**Steps:** **Open again** on the first day.

**Expected:** It leaves the list, guests can plan it, and the host is emailed.

### I11. The host's side · 5 min · backoffice
**Steps:** As Senchi Retreat's owner, open the product → **Schedule**. Close a date yourself with the note "Repairs". Then look at the partner's page again.

**Expected:** The partner's dates say **Closed by Test Partner Kitchen**. On the partner's page yours says "closed by your host", with no **Open again** and no note.

### I12. The host changes the days meanwhile · 4 min · backoffice
**Steps:** Leave the partner's page open. As the host, remove one of the schedule's rules. On the partner's page, change a time and save.

**Expected:** "Your host changed these days since you opened them. Open this page again." Nothing is saved.

### I13. A host that sets the days itself · 6 min · sysadmin
**Steps:** As Senchi Retreat's owner, Settings → **Booking rules** → **Partners' days and times** → **The host; partners ask**, with a reason. Wait 15 seconds and open the partner's page. Close a date. Then go back to the platform's rule.

**Expected:** The days show in words, with "Senchi Retreat sets the days and times. Message them to change yours." Closing a date still works.

### I14. A member, and another partner · 3 min · sysadmin
**Steps:** Open Days and times as the partner's member. Then, as a member of another partner, open the same page's address under your own organisation.

**Expected:** The member reads it with nothing to change. The other partner sees "You can't change the days of this one".

### I15. On a laptop · 2 min · backoffice
**Steps:** Open the page on a laptop.

**Expected:** Nothing cut off or overlapping. Tapping a day's word ticks that day in its own set only.
