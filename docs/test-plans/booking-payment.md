# Senchi test plan: booking and payment

Numbered tests for booking submit and holds (#35, PR #302), several payers (#104, PR #307), Paystack notices (#37, PR #308) and guest checkout (#36, PR #310); then partner answers (#38, PR #318, section F), quotes (#39, PR #322, G), the daily check with Paystack (#312, PR #325, H) and money that needs attention (#313, PR #326, I). Report failures by number. Every expected figure was worked out by running the code against the seeded catalogue.

*Moved word for word from its Claude Doc (first written 6 Dec 2026) on 16 Dec 2026 (#484, D156).*

## 0. Test data

Everything runs on staging (https://senchi-experiences-production.up.railway.app) with Paystack's test key, so no real money moves. Sections A and B need PR #302 merged; C, D and E need all four (#302, #307, #308 and the #36 PR).

- **Sign in** as your sys-admin account with two-step sign-in on. Go to **System configuration → Payments** and scroll to card **6. Book a test day**. Guests can't book until booking opens, so this card is how you book as a guest would.
- **Contact:** the card books with your own name and email.
- **Dates:** use Wednesdays at least three weeks ahead, a fresh one where a test says so, because a paid flat stays booked on staging. Call them W1, W2, W3… The expected balance date is always 7 days before the date you pick.
- **Paystack test payments:** pay with Paystack's test card (on its checkout page) or the MTN test number. Leave a checkout page open without paying when a test asks you to.
- **What the published stays cost** (from the seeds): F2 and F3 GH₵704.00 a night (GH₵880.00 on Friday and Saturday nights, GH₵1,115.00 on peak dates, #209), sleep 2, one each per night, check-in 14:00 · F1 GH₵1,877.00, sleeps 8 · F4, F5a (the garden studio) and F5b (the deck studio) the same as F2; F5a sleeps 2 and is the studio in the tests below · F5, the garden suite GH₵1,232.00 (GH₵1,525.00 weekend, GH₵1,936.00 peak), sleeps 6, and shares its nights with F5a and F5b (#274) · Family room for three GH₵1,056.00 (on request, 4 a night) · Riverside room with breakfast GH₵763.00 (on request, no schedule) · Cabin for two GH₵939.00 (at least 2 nights from Friday or Saturday) · Hilltop chalet GH₵1,643.00 (Fridays and Saturdays only).
- **Policies:** A stay at Senchi and Anniversary use Standard: 30% now, the rest 7 days before. Graduation and Lake day-out use Day trip: paid in full. Team day-out books by quote.

Card 6 shows amounts without the thousands comma (GH₵1408.00 for the 1,408.00 below).

## A. Booking a day: prices, deposits, holds and refusals

In card 6 set the fields, then **Book**. Amounts are in GH₵. "Held until" is 15 minutes after you tap Book.

### A1. F3 one night: totals deposit balance and hold · 4 min · sysadmin
**Steps:** Occasion · date · guests · nights · stops: A stay at Senchi · W1 · 2 · 1 · `senchi-f3`

**Expected:** Status awaiting\_payment. Total 704.00, Pay now 211.20, Balance 492.80 by W1 minus 7 days, Paid 0.00, Held until 15 min from now. One line: F3, a flat for two · W1 · 14:00 · 1 room × 1 night · 704.00 · held. A green **Pay GH₵211.20** button

### A2. F3 two nights · 2 min · sysadmin
**Steps:** Occasion · date · guests · nights · stops: A stay at Senchi · W2 · 2 · 2 · `senchi-f3`

**Expected:** Total 1,408.00, Pay now 422.40, Balance 985.60. Units 1 room × 2 nights, line held

### A3. Three guests in a flat for two is refused · 2 min · sysadmin
**Steps:** Occasion · date · guests · nights · stops: A stay at Senchi · W3 · 3 · 1 · `senchi-f3`

**Expected:** Red notice "Not booked: Part of your day can't be booked on that date." (F3 sleeps 2, so 3 guests need 2 rooms and it has 1). Nothing appears below the form

### A4. F1 for six · 2 min · sysadmin
**Steps:** Occasion · date · guests · nights · stops: A stay at Senchi · W1 · 6 · 1 · `senchi-f1`

**Expected:** Total 1,877.00, Pay now 563.10, Balance 1,313.90. Line F1, the big flat · 14:00 · 1 room × 1 night · held

### A5. On-request family room is requested and held · 2 min · sysadmin
**Steps:** Occasion · date · guests · nights · stops: A stay at Senchi · W1 · 3 · 1 · `test-lakeside-family-room`

**Expected:** Total 1,056.00, Pay now 316.80, Balance 739.20. Line Family room for three · 14:00 · requested (the partner confirms). Status still awaiting\_payment with a Held until time

### A6. Riverside room with no schedule is requested · 2 min · sysadmin
**Steps:** Occasion · date · guests · nights · stops: A stay at Senchi · W1 · 2 · 1 · `test-riverside-room`

**Expected:** Total 763.00, Pay now 228.90, Balance 534.10. Line Riverside room with breakfast · Time — · requested (no schedule, so nothing is held, but the booking still has 15 minutes to pay)

### A7. Team day-out becomes a request with nothing held · 3 min · sysadmin
**Steps:** Occasion · date · guests · nights · stops: Team day-out · W1 · 25 · 0 · (empty)

**Expected:** Status requested. Total, Pay now, Balance and Held until all —. Three lines, each — for time, units and amount, line to\_price: Group transfer from Accra, Resort day pass with lunch, Volta cruise for the group. No Pay button

### A8. Weekend cabin needs two nights from Friday · 3 min · sysadmin
**Steps:** Occasion · date · guests · nights · stops: A stay at Senchi · a Friday 3+ weeks ahead · 2 · 1 · `test-weekend-cabin`

**Expected:** Red "Part of your day can't be booked on that date." (at least 2 nights when you arrive on a Friday). With nights 2 it books: Total 1,878.00

### A9. Hilltop chalet closed on a Wednesday · 2 min · sysadmin
**Steps:** Occasion · date · guests · nights · stops: A stay at Senchi · W1 · 4 · 1 · `test-hilltop-chalet`

**Expected:** Red "Part of your day can't be booked on that date." (Fridays and Saturdays only)

### A10. Past date refused · 1 min · sysadmin
**Steps:** Occasion · date · guests · nights · stops: A stay at Senchi · 2026-12-01 · 2 · 1 · `senchi-f2`

**Expected:** Red "That date has passed."

### A11. Graduation stay paid in full · 2 min · sysadmin
**Steps:** Occasion · date · guests · nights · stops: Graduation · W1 · 1 · 1 · `senchi-f5a`

**Expected:** Total 704.00, Pay now 704.00, Balance 0.00 with no date (a day-trip policy is paid in full). Line F5a, the garden studio · held

### A12. Inside the 7-day window the whole total is due · 2 min · sysadmin
**Steps:** Occasion · date · guests · nights · stops: A stay at Senchi · a date 3 days from today · 2 · 1 · `senchi-f2`

**Expected:** Pay now 704.00, Balance 0.00: inside the 7-day window the whole total is paid at booking (D57)

### A13. The log's line without personal details · 3 min · sysadmin
**Steps:** Occasion · date · guests · nights · stops: After A1, open **System → Activity**

**Expected:** A row booking.submitted with the booking code as its target and details showing the status and 70400; no name, phone or email anywhere in it

## B. Keeping places: retries, full nights, running out

Use a fresh Wednesday, W4, and F2 (one room a night). Don't pay anything in this section.

### B1. Book F2 for W4 · 2 min · sysadmin
**Steps:** A stay at Senchi · W4 · 2 guests · 1 night · `senchi-f2` → **Book**

**Expected:** A booking code, status awaiting\_payment, Total 704.00, Pay now 211.20

### B2. Booking the same room again is refused · 2 min · sysadmin
**Steps:** Without changing anything, tap **Book** again

**Expected:** Red "Not booked: Part of your day just filled up. Try another time or date." The first booking still shows its code (B1 holds the only room)

### B3. Sending the same booking again returns it · 2 min · sysadmin
**Steps:** Tap **Send the same booking again**

**Expected:** The same booking code as B1, not a new one (a retry from a phone returns the booking it already made)

### B4. Same key with different details is refused · 2 min · sysadmin
**Steps:** Change Guests to 1, then tap **Send the same booking again**

**Expected:** Red "That booking was already sent with different details. Start a new booking to change it."

### B5. Second night of a two-night hold is taken · 3 min · sysadmin
**Steps:** Book F3 for W5 with 2 nights; then Book F3 for the day after W5 with 1 night

**Expected:** First: Total 1,408.00, line 1 room × 2 nights. Second: red "Part of your day just filled up" (its second night is held)

### B6. Unpaid booking expires after 15 minutes · 18 min · sysadmin
**Steps:** Wait 16 minutes after B1, then tap **Check status** on the B1 booking (Book it again with B3's button if the card has moved on)

**Expected:** Within about a minute of the 15 minutes running out: status expired, Held until —

### B7. Room is free again after expiry · 2 min · sysadmin
**Steps:** Straight after B6, book F2 for W4 again (Guests 2)

**Expected:** A new booking code, awaiting\_payment: the room is free again

### B8. Nobody signed out can book before opening · 2 min · sysadmin
**Steps:** During B1's 15 minutes, open a private window, go to `/api/bookings` signed out, or ask anyone not signed in to book

**Expected:** Not possible: only a signed-in sys-admin can book until booking opens. (The smoke test checks the 403)

## C. Paying: deposit, balance, full payment, second taps

The server works out every amount; the card only shows it. After Paystack, you land back on System → Payments and card 6 reloads your booking by itself.

### C1. Pay the deposit and come back confirmed · 6 min · sysadmin
**Steps:** Book A stay at Senchi · W6 · 2 guests · 1 night · `senchi-f3`, tap **Pay GH₵211.20**, pay with the test card

**Expected:** Paystack's page asks for GH₵211.20. Back on the page: "Waiting for the server to hear from Paystack…" for a few seconds, then status confirmed, Paid 211.20, Held until —, line accepted. A payments table: `SNCH-…-1` · deposit · 211.20 · success. The button now reads **Pay GH₵492.80**

### C2. Pay the balance and the booking is paid · 4 min · sysadmin
**Steps:** Tap **Pay GH₵492.80** and pay

**Expected:** Status paid, Paid 704.00. Payments: `-1` deposit 211.20 success and `-2` balance 492.80 success. No Pay button

### C3. A second tap reopens the same checkout · 4 min · sysadmin
**Steps:** Book F2 for W6, tap Pay, and on Paystack's page don't pay: press Back. Tap Pay again

**Expected:** The same Paystack page opens, with the same reference ending `-1` and GH₵211.20 (a second tap within 30 minutes never starts a second checkout). Check status: one payment, `-1`, initialized

### C4. Day-trip policy pays in full and goes to paid · 4 min · sysadmin
**Steps:** Graduation · W6 · 1 guest · 1 night · `senchi-f5a` → **Pay GH₵704.00**, pay

**Expected:** Straight to status paid, Paid 704.00, one payment `-1` · full · success

### C5. Paying after the hold ran out is refused · 18 min · sysadmin
**Steps:** Book F2 for W7, wait 16 minutes, tap Pay

**Expected:** Red "Could not start checkout: Your places were let go because the time to pay ran out. Book again to hold them."

### C6. Mobile money test payment confirms · 5 min · sysadmin
**Steps:** Book F3 for W7, tap Pay, choose mobile money with Paystack's MTN test number

**Expected:** After the test prompt, back on the page: confirmed, payment `-1` deposit 211.20 success

### C7. No Pay button on a request · 1 min · sysadmin
**Steps:** On the A7 booking (Team day-out, requested), look for a Pay button

**Expected:** None: a request waits for a quote

### C8. Audit trail of a paid booking · 3 min · sysadmin
**Steps:** After C1 and C2, open **System → Activity** and pull the story of each code

**Expected:** For the C1 code: booking.submitted, payment.checkout\_started (reference `-1`, 21120), booking.confirmed, payment.checkout\_started (`-2`, 49280), booking.paid. No name, phone or email in any row

## D. Paystack notices and refunds

Card 5 lists what Paystack sent, with a new **Handled** column; tap its refresh button after each step.

### D1. Card 5 shows the deposit notice as processed · 3 min · sysadmin
**Steps:** After C1, refresh card 5

**Expected:** A charge.success row: reference `SNCH-…-1`, GH₵211.20, success, Handled processed, with "booking confirmed" or "already applied" under it (the latter when the page's own check got there first)

### D2. Console test charge is ignored · 3 min · sysadmin
**Steps:** Card 1: pay GH₵1 with a test checkout, then refresh card 5

**Expected:** A charge.success row `TEST-…-1`, Handled ignored, "not ours" (console tests aren't booking payments)

### D3. Partial refund of a booking payment · 4 min · sysadmin
**Steps:** Card 3: reference = C2's balance payment (`SNCH-…-2`), amount 100 → Refund

**Expected:** Refund pending. Later card 5 shows refund.processed, Handled processed, "refund processed" and how it was found (Paystack's test refunds can take a while)

### D4. Refund larger than what is left is refused · 2 min · sysadmin
**Steps:** Card 3: the same reference, amount 400

**Expected:** Red: "At most 392.80 cedis can still be refunded on this payment"

### D5. Full refund from a notice row · 3 min · sysadmin
**Steps:** Card 5: tap **Refund** on C1's charge row (`-1`)

**Expected:** A full refund of GH₵211.20 starts, pending. The booking stays paid; refunds on a booking still going ahead don't change its status

### D6. No personal details in notices · 2 min · sysadmin
**Steps:** Look through every row of card 5

**Expected:** No guest name, email or phone anywhere

### D7. What Paystack's news of a refund carries · 5 min · sysadmin
**Steps:**
1. Card 3: reference = C2's balance payment (`SNCH-…-2`), amount 2 → Refund. A console test charge (`TEST-…`) won't do: its refund is ignored.
2. Wait for a `refund.processed` row in card 5 (Paystack's test refunds can take a while) and read the small print under **Handled**.

**Expected:** Handled **processed**, "refund processed (by …)": **by Paystack's id**, **by our own reference** or **by its payment and amount**, with "the notice had no id" when it had none. Report the exact words: any of the three passes, and they tell us what Paystack really sends. A second refund of the same amount on the same payment may be listed in card 8 instead when the words are "by its payment and amount"

### D8. Our own reference on a refund, at Paystack · 10 min · sysadmin
**Steps:** Follow "Our own reference on a refund" in part 3 of the Paystack test guide (`docs/paystack-test-guide.md`), with the test key and a new GH₵2 test payment.

**Expected:** Asked before it is sent: `"status": true` and an empty `"data"`. Sent: a refund of 100. Asked again: that one refund, with its `transaction` and `amount`. Sent a second time: refused, with 409. Report any other answer whole, without the key.

### D9. A refund under GH₵1 is refused by hand · 2 min · sysadmin
**Steps:** Card 3: reference = C2's balance payment (`SNCH-…-2`), amount 0.50 → Refund

**Expected:** Red: "Paystack sends nothing under 1.00 cedis. Refund 1.00 or more, or pay it by mobile money." Nothing new in card 5

### D10. A goodwill is never asked for again · 10 min · sysadmin
**Steps:**
1. Book F2 as in C1 for a new day more than 14 days away, and pay the deposit (GH₵211.20).
2. Card 3: reference = that payment (`SNCH-…-1`), amount 50 → Refund. Wait for it in card 5.
3. Open the guest's booking page, then the booking in Senchi Retreat → Bookings. There, tap **Email their booking** and send it, then tap **Change the date** and pick another day at the same price (a weekend night can cost more), without saving.
4. On the booking page pay the rest, then read the receipt in your email, the page and the booking again.

**Expected:** After the refund: **Left to pay GH₵492.80** on the page, in the back office and in the box, and "Still to pay: GH₵492.80" in the email. Paystack asks for GH₵492.80. After paying: "Paid so far: GH₵704.00 of GH₵704.00" on the receipt with nothing still to pay, and the page and the booking say it is paid, with GH₵50.00 refunded and nothing left

### D11. A refund for a cheaper day · 10 min · sysadmin
**Steps:**
1. Book F2 as in C1 for a weekend night more than 14 days away, and pay it in full (deposit, then balance): GH₵880.00.
2. In the booking, tap **Change the date** and pick a weeknight, without saving.
3. Card 3: reference = the balance's payment (`SNCH-…-2`), amount 176, **For a cheaper day** → Refund. Open the guest's booking page.
4. **Change the date** again to that weeknight, read the box, and move it. Read the refund's line in the booking.
5. **Change the date** back to a weekend night, and move it. Open the guest's page again.

**Expected:** 2: "The new day costs less than the guest has paid…". 3: the page still says everything is paid. 4: the box says "GH₵176.00 refunded for a cheaper day comes off the price", total GH₵704.00, left GH₵0.00; the line says "for a cheaper day (GH₵176.00 off the price so far)". 5: left to pay is GH₵176.00 in the box, in the booking and on the page, and Paystack asks for GH₵176.00

### D12. What a refund starts as · 3 min · sysadmin
**Steps:** At the bottom of **System → Bookings**, in **Refunds**, set **A refund made by hand starts as** to "For a cheaper day…" → **Review and save** with a reason. Open System → Payments. Then put it back.

**Expected:** The default is "A goodwill: never asked for again". Card 3 starts on **For a cheaper day** after the change, and on **A goodwill** once it is back. Both saves show in the card's history with your reason

## E. Late payments

A guest who pays after their 15 minutes ran out gets the places if they're still free, and all their money back if not. Each test takes about 20 minutes; use W8.

Tip: if Paystack's page times out before 16 minutes, start again; nothing is charged for an unpaid checkout.

### E1. Late payment with the room still free is confirmed · 20 min · sysadmin
**Steps:** Book F2 for W8 (2 guests, 1 night), tap Pay, and leave Paystack's page open for 16 minutes. Then pay with the test card

**Expected:** Back on the page: confirmed, Paid 211.20, payment `-1` success, line accepted. Card 5: processed, "booking confirmed"

### E2. Late payment after the room went is refunded · 22 min · sysadmin
**Steps:** Booking X: book F3 for W8, tap Pay, leave Paystack's page open. After 16 minutes, in a second tab on System → Payments, book F3 for W8 again (booking Y): it books, awaiting\_payment. Now pay X in the first tab

**Expected:** X: status expired, Paid 211.20, payment `-1` success. Card 5: processed, "refunding: late\_payment; refund of late\_payment started". Y keeps the room

### E3. Refund processed marks the booking refunded · 10 min · sysadmin
**Steps:** After E2, wait for Paystack to finish the test refund, then refresh card 5 and tap **Check status** on X

**Expected:** Card 5: refund.processed, "refund processed; booking refunded". X: status refunded, Paid 211.20 (refunded 211.20); its payment row shows · refunded 211.20

### E4. Audit trail of a late-payment refund · 3 min · sysadmin
**Steps:** System → Activity, pull the story of X

**Expected:** booking.submitted, payment.checkout\_started, booking.expired, payment.refund\_requested, booking.payment\_refunded, payment.refund\_processed, booking.refunded, each with the code and no personal details

## F. Stops a partner must confirm (#38)

Staging's on-request stays: Family room for three (`test-lakeside-family-room`, held at 14:00) and Riverside room with breakfast (`test-riverside-room`, no schedule, so nothing is held). The partner's deadline starts when you pay: 4 hours if that ends by 20:00, otherwise 10:00 the next morning. Use fresh Wednesdays W9 to W12.

### F1. On-request family room is asked and held · 3 min · sysadmin
**Steps:** A stay at Senchi · W9 · 3 guests · 1 night · `test-lakeside-family-room` → **Book**

**Expected:** Total 1,056.00, Pay now 316.80, Balance 739.20. Line requested at 14:00, no deadline yet, with **Partner said yes** and **Partner said no** buttons

### F2. Paying starts the partner's deadline · 5 min · sysadmin
**Steps:** Pay GH₵316.80

**Expected:** Status awaiting\_partner, Paid 316.80. Under the line: "partner answers by" 4 hours after you paid (paid at 10:15 → 14:15), or 10:00 tomorrow if you paid after 16:00

### F3. Partner yes confirms the booking · 2 min · sysadmin
**Steps:** Tap **Partner said yes**

**Expected:** Green "Recorded: yes — booking confirmed". Status confirmed, line accepted, the buttons gone, **Pay GH₵739.20** shown

### F4. Partner no cancels and refunds in full · 8 min · sysadmin
**Steps:** Book the family room for W10 (3 guests), pay, then **Partner said no**

**Expected:** Status cancelled, with partner\_declined beside it; line declined (partner); Paid 316.80 and payment `-1` success. Card 5 later shows refund.processed and **Check status** shows refunded, refunded 316.80

### F5. Decline needs two-step sign-in · 3 min · sysadmin
**Steps:** On F4, if two-step sign-in is off for you

**Expected:** Red "Not recorded: Turn on two-step sign-in in Settings → Security before a decline refunds a guest"; nothing changes. Turn it on and repeat F4

### F6. No answer by the deadline cancels and refunds · 10 min · sysadmin
**Steps:** A stay at Senchi · W11 · 2 · 1 · `test-riverside-room`, pay GH₵228.90, answer nothing

**Expected:** awaiting\_partner with a deadline. Within a minute after the deadline: cancelled, partner\_timeout, line declined (timeout), refund started; later refunded

### F7. Yes before paying confirms on payment · 5 min · sysadmin
**Steps:** Book the family room for W12 (3 guests), tap **Partner said yes** before paying, then pay

**Expected:** After the yes: line accepted, still awaiting\_payment. After paying: straight to confirmed

### F8. Day paid in full goes to paid on yes · 5 min · sysadmin
**Steps:** Graduation · W12 · 1 guest · 1 night · `test-lakeside-family-room` → Pay GH₵1,056.00, then **Partner said yes**

**Expected:** Before the yes: awaiting\_partner, Paid 1,056.00. After: paid

### F9. Audit trail of a declined booking · 3 min · sysadmin
**Steps:** System → Activity, pull the story of F4's code

**Expected:** booking.submitted, payment.checkout\_started, booking.awaiting\_partner, booking.line\_declined, booking.cancelled (reason partner\_declined), payment.refund\_requested; no personal details

### F10. Instant per day hint on the product form · 1 min · sysadmin
**Steps:** Catalogue → any product → Instant per day

**Expected:** The hint reads "0 = no limit; past it, on request". (The allotment itself is checked by the smoke test: staging has no instant day trips yet)

## G. Quotes: team day-outs and groups above 10 (#39)

Card 6 shows **Quote it** under a booking that is requested or quoted. Prices are typed in cedis. Use W13 and W14.

### G1. Team day-out books as a request · 3 min · sysadmin
**Steps:** Team day-out · W13 · 25 guests · 0 nights · (empty) → **Book**

**Expected:** Status requested, Total —. **Quote it** lists Group transfer from Accra, Resort day pass with lunch and Volta cruise for the group, each at 0, and Valid until a week from today

### G2. A quote of zero is refused · 2 min · sysadmin
**Steps:** Leave the cruise at 0 and the others at 0 too, **Send quote**

**Expected:** Red "Quote not saved: A quote needs a total above zero."

### G3. Send a quote with a 50% deposit · 4 min · sysadmin
**Steps:** Prices 3,000, 4,500 and 6,000, a note, **Send quote**

**Expected:** "Quote saved: quote sent". Status quoted; Total 13500.00, Pay now 6750.00 (50%), Balance 6750.00 by W13 minus 7 days; lines quoted with their amounts; "(valid until …)" beside Quote it; **Pay GH₵6750.00**

### G4. Update the quote · 2 min · sysadmin
**Steps:** Change the cruise to 6,500, **Update the quote**

**Expected:** "quote updated". Total 14000.00, Pay now 7000.00, Balance 7000.00

### G5. Valid-until date limits · 3 min · sysadmin
**Steps:** Set Valid until to yesterday, **Update the quote**

**Expected:** Red "The quote can't run out before today." Set it after W13: red "The quote must run out on or before the day of the trip."

### G6. Pay the deposit then the balance · 8 min · sysadmin
**Steps:** **Pay GH₵7000.00** and pay

**Expected:** Status confirmed, every line accepted, payment `-1` deposit 7000.00. **Pay GH₵7000.00** again for the balance → paid. Quote it is gone

### G7. A group above 10 asks for a quote · 4 min · sysadmin
**Steps:** Graduation · W14 · 12 guests · 1 night · `test-riverside-room`

**Expected:** Status requested (a group above 10 always asks for a quote), Total 4578.00 from the engine, nothing held. Quote it prefilled with 4,578. **Send quote** → Pay now 4578.00, Balance 0.00 (Graduation is paid in full)

### G8. A group of 10 books straight away · 2 min · sysadmin
**Steps:** Same as G7 with 10 guests

**Expected:** Books straight away: awaiting\_payment, Total 3815.00, Held until 15 minutes from now

### G9. Quote inside the balance window is due in full · 3 min · sysadmin
**Steps:** Team day-out · a date 5 days away · 15 guests; quote 1,000 for each stop

**Expected:** Pay now 3000.00, Balance 0.00: inside the 7-day window the whole quote is due

### G10. An expired quote can't be paid · 5 min · sysadmin
**Steps:** On G9's quote, set Valid until to today and wait until tomorrow (or ask Claude to back-date it on staging), then tap Pay

**Expected:** Red "This quote ran out on … Ask for a new one." Check status: expired

### G11. Audit trail of a quote · 3 min · sysadmin
**Steps:** System → Activity, pull the story of G1's code

**Expected:** booking.submitted, booking.quoted, booking.requoted, payment.checkout\_started, booking.confirmed, payment.checkout\_started, booking.paid

## H. Daily check with Paystack (#312)

Card 7 in System → Payments. Staging checks against Paystack's test account, so the counts are your own test payments that day.

### H1. Last night's check is listed · 2 min · sysadmin
**Steps:** The morning after merging, open card 7

**Expected:** A row for yesterday, run at about 02:13, result ok (or problems, listed underneath), with counts for At Paystack, Matched, Applied and Not bookings

### H2. Check a past day by hand · 4 min · sysadmin
**Steps:** Pick the day you did section C and tap **Check this day now**

**Expected:** Toast "Checked \<day>" with the counts. At Paystack = every test transaction that day in Paystack's dashboard (paid or not); Matched = your booking payments that day; Not bookings = card 1's TEST- charges. Result ok if nothing disagrees. One row for that day, marked "run by hand"

### H3. A payment whose notice never came is applied · 15 min · sysadmin
**Steps:** In Paystack's test dashboard, change the webhook URL to `https://example.com/none`. Book F2 for a fresh Wednesday, tap Pay, pay, and close the tab as soon as Paystack says paid (don't come back). Put the webhook URL back. Check today

**Expected:** Result problems: your payment listed as missed\_notice, "applied by the check: booking confirmed". Applied 1. System → Activity shows it confirmed, for that booking's code

### H4. A future day is refused · 1 min · sysadmin
**Steps:** Pick a day after today, tap **Check this day now**

**Expected:** Red "Check not run: That day hasn't happened yet."

### H5. Signed out the checks are refused · 1 min · sysadmin
**Steps:** In a private window, open `/api/payments/reconciliations`

**Expected:** Refused (401), no data

### H6. No personal details in the checks · 2 min · sysadmin
**Steps:** Read every row and problem

**Expected:** References, amounts and statuses only; no names, phones or emails

## I. Money that needs attention (#313)

Card 8 in System → Payments, and an email to the super admins' address for each item. Most of these come from tests you run in E, F and H; check card 8 and your inbox after each.

### I1. Partner no is listed and emailed · 3 min · sysadmin
**Steps:** After F4 (partner said no), refresh card 8

**Expected:** An open item partner\_declined with the booking code: "The partner said no, so the booking was cancelled and its places given back. Refund started for SNCH-…-1." and "emailed" under it

### I2. The email names the booking and what to do · 3 min · sysadmin
**Steps:** Check your inbox for I1

**Expected:** Subject "Show Up And Go: A partner said no: booking cancelled and refunded (SNCH-…)". Body: the code, what happened, "Next: Tell the guest, and offer another date or partner if you can.", a link to System → Payments. No guest name, phone or email

### I3. A late-payment refund is listed · 2 min · sysadmin
**Steps:** After E2 (late payment, room gone)

**Expected:** payment\_refunded with the code, reference `-1` and GH₵211.20: "It was paid after its 15 minutes ran out and its places had gone, so it was refunded in full (late\_payment)." Emailed

### I4. A partner timeout is listed · 2 min · sysadmin
**Steps:** After F6 (no answer in time)

**Expected:** partner\_timeout: "The partner didn't answer by the deadline, so the booking was cancelled…"

### I5. A missed notice found by the daily check is listed · 2 min · sysadmin
**Steps:** After H3 (missed notice applied by the daily check)

**Expected:** reconciliation\_problem: "\<day>, missed\_notice: Paid at Paystack but initialized here: the notice never arrived; applied by the check: booking confirmed."

### I6. Mark resolved and show resolved · 2 min · sysadmin
**Steps:** Tap **Mark resolved** on I1

**Expected:** It leaves the list. Turn on **Show resolved**: it is back, grey, without the button

### I7. Signed out the list is refused · 1 min · sysadmin
**Steps:** In a private window, open `/api/payments/attention`

**Expected:** Refused (401), no data

### I8. Not sent says why · 2 min · sysadmin
**Steps:** If an item says "not sent: …" instead of "emailed"

**Expected:** The reason is shown (for example the Resend key isn't set on staging). The item is still listed; tell Claude so the server's email can be fixed

## J. Cancelling for a guest, and a stop's own terms (#323)

Needs the #323 pull request merged. Card 6 now shows **Cancel it** under a booking that hasn't ended: pick why, tap **Preview the refund**, then the red button. Expected amounts below were worked out by running the code. Use fresh Wednesdays W15, W16 and W17. Your sys-admin account needs two-step sign-in on.

### J1. Give the studio its own cancellation terms · 3 min · sysadmin
**Steps:** In Senchi Retreat → Catalogue, open F5a, the garden studio (`senchi-f5a`) and give it its own cancellation terms: at least 3 days before the partner keeps 50%; 0 days, keeps 100%. Save

**Expected:** Saved. Its page's Cancelling line reads "Cancel 3 or more days before for half, and no refund within 3 days."

### J2. Book F3 and the studio: own terms on the studio line · 3 min · sysadmin
**Steps:** Card 6: A stay at Senchi · W15 · 2 guests · 1 night · stops `senchi-f3,senchi-f5a` → Book

**Expected:** Total 1408.00, Pay now 422.40, Balance 985.60. Two lines: F3 704.00 held; F5a, the garden studio 704.00 held with "own terms: 3+ days 50%, 0+ days 0%" under it. F3 shows no own terms

### J3. Editing the product later leaves the booking's terms · 2 min · sysadmin
**Steps:** Change the studio's terms on its catalogue page (say partner keeps 0% at 0 days), then tap Check status on J2

**Expected:** The studio line still says "own terms: 3+ days 50%, 0+ days 0%": a booking keeps the terms it was made with. Put J1's terms back

### J4. Pay deposit then balance · 4 min · sysadmin
**Steps:** Pay J2's deposit (GH₵422.40), come back, then pay the balance (GH₵985.60)

**Expected:** Status paid. Two payments: …-1 deposit 422.40 and …-2 balance 985.60, both success

### J5. Preview a guest cancellation: kept by each line's terms and split newest first · 2 min · sysadmin
**Steps:** Cancel it: keep "The guest asked", tap Preview the refund

**Expected:** "\<days to W15> days before. Keeps GH₵352.00 by the terms. Refund GH₵1056.00: GH₵985.60 from SNCH-…-2, GH₵70.40 from SNCH-…-1." (F3 is 14+ days out so all of it comes back; the studio keeps half of 704.00.) Nothing has changed yet

### J6. Preview a full refund · 1 min · sysadmin
**Steps:** Pick "Full refund (partner or weather)" and preview again

**Expected:** The preview clears when you switch; then "Everything paid goes back. Refund GH₵1408.00: GH₵985.60 from SNCH-…-2, GH₵422.40 from SNCH-…-1." Switch back to "The guest asked" and preview again (J5's line)

### J7. Cancel and refund · 2 min · sysadmin
**Steps:** Tap "Cancel and refund GH₵1056.00"

**Expected:** Green "Cancelled: Refund of GH₵1056.00 started". Status cancelled with "guest" beside it; both lines cancelled; the Cancel it section is gone

### J8. After the refunds process it stays cancelled · 3 min · sysadmin
**Steps:** When Paystack has processed the refunds (test mode: usually minutes), tap Check status

**Expected:** Paid 1408.00 (refunded 1056.00); …-2 refunded 985.60, …-1 refunded 70.40. Status stays cancelled (GH₵352.00 is kept), not refunded

### J9. The cancelled room books again · 1 min · sysadmin
**Steps:** Book F3 for W15 again (2 guests, 1 night)

**Expected:** It books (awaiting\_payment): J7 gave the room back

### J10. Inside 7 to 13 days a deposit smaller than what's kept refunds nothing · 4 min · sysadmin
**Steps:** A stay at Senchi · the date 10 days from today · 2 · 1 · `senchi-f2` → Book, pay GH₵211.20, then preview "The guest asked"

**Expected:** Status confirmed. "10 days before. Keeps GH₵211.20 by the terms. Refund GH₵0.00." The button reads "Cancel, nothing to refund" (half of 704.00 is kept, more than the deposit, and nothing more is asked). Tap it: cancelled, no refund

### J11. Before the partner says yes everything goes back · 4 min · sysadmin
**Steps:** A stay at Senchi · W16 · 2 · 1 · `test-riverside-room` → Book, pay GH₵228.90 (don't answer for the partner), then preview "The guest asked"

**Expected:** Status awaiting\_partner. "\<days to W16> days before. Keeps GH₵0.00 by the terms. Refund GH₵228.90: GH₵228.90 from SNCH-…-1." (The room's partner hasn't said yes, so it keeps nothing.) Cancel: cancelled; once Paystack processes it, refunded

### J12. An unpaid booking cancels and lets its hold go · 2 min · sysadmin
**Steps:** A stay at Senchi · W17 · 2 · 1 · `senchi-f2` → Book, don't pay, preview

**Expected:** "Nothing has been paid. Refund GH₵0.00." Cancel: status cancelled, Held until —. Book F2 for W17 again: it books

### J13. The log's line with no contact details · 2 min · sysadmin
**Steps:** System → Activity after J7

**Expected:** booking.cancelled for the code with from paid, reason guest, daysBefore, keptPesewas 35200, refundPesewas 105600; two payment.refund\_requested rows. No name, phone or email

### J14. Signed out the cancel preview is refused · 1 min · sysadmin
**Steps:** In a private window, open `/api/host/senchi/bookings/<J2's code>/cancel`

**Expected:** Refused (401), no amounts

### J15. Clear the studio's own terms · 1 min · sysadmin
**Steps:** Finally, clear the studio's own terms on its catalogue page

**Expected:** Its page's Cancelling line shows the occasion's terms again

### J16. A refund under GH₵1 goes back as GH₵1 · 8 min · sysadmin
**Steps:**
1. A stay at Senchi · a day 7 to 13 days from now · 2 · 1 · `senchi-f2` → Book, then pay the deposit and the balance (GH₵704.00 in all).
2. Card 3: reference = its balance payment (`SNCH-…-2`), amount 351.70 → Refund.
3. Open the booking in Senchi Retreat → Bookings → **Cancel**, "The guest asked to cancel". Read the window, then **Cancel the booking**.
4. Once Paystack has processed it (card 5), open the booking again.

**Expected:** The window: "Refund GH₵1.00 · kept GH₵352.00", and under it "GH₵1.00 back on SNCH-…-2 (GH₵0.30, rounded up: Paystack sends nothing under GH₵1)". Cancelled: "GH₵1.00 is going back to the guest." On the booking's payment: "Refund GH₵1.00 (GH₵0.30 rounded up), cancelled: paid back". The booking stays cancelled

### J17. Less than GH₵1 left can't go · 6 min · sysadmin
**Steps:**
1. Book F2 as in J16 for a day more than 14 days away and pay only the deposit (GH₵211.20).
2. Card 3: that payment (`SNCH-…-1`), amount 210.90 → Refund.
3. Cancel the booking with **Full refund** and a reason.

**Expected:** The window: "GH₵0.30 on SNCH-…-1 can't go: Paystack sends nothing under GH₵1. 82Brands pays it by mobile money." After cancelling, card 8 lists GH₵0.30 and ends "Pay the guest by mobile money, then mark this resolved." Card 5 has no new refund

### J18. A refused order goes back whole when the stay is cancelled · 15 min · sysadmin
**Steps:**
1. Set up a stay in F2 from today, paid in full, as parts 0 and 01 of the in-stay test plan say (one night is enough), and order something from its menu; pay it.
2. Card 3: reference = the stay's own payment (`SNCH-…-1`), amount 50 → Refund.
3. As a member of the host's team (no two-step sign-in), say you can't do the order.
4. As the owner open the booking → **Cancel**, "The guest asked to cancel". Read the window, then **Cancel the booking**.

**Expected:** The window's refund is exactly what the order cost, the line under it says that much was owed back already, from the order's own payment, and what is kept is the stay's price less GH₵50.00 (terms keep all of a stay cancelled on its first day). After cancelling, the refund is on its way and card 8 has nothing about the order

## K. An assistant books through the public API (#119)

Needs the #119 pull request merged. You play the assistant from the browser's console: sign in on staging as your sys-admin (until booking opens only a sys-admin may book), open any page of the site, press F12 and choose Console. Type `allow pasting` first if Chrome asks. W18 is a fresh Wednesday. Paste this once, putting W18's date in:

```
const W18 = '2027-04-07'
const trip = { theme: 'graduation', date: W18, guests: 1, nights: 1, stops: ['senchi-f5a'] }
const post = (path, body, key) => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', ...(key ? { 'idempotency-key': key } : {}) }, body: JSON.stringify(body) }).then(async r => { const j = await r.json(); console.log(r.status, j); return j })
const book = (key, extra = {}) => post('/api/v1/bookings', { ...trip, contact: { name: 'Josh test', email: 'you@example.com' }, agent: { name: 'Josh console' }, ...extra }, key)
```

### K1. An assistant's quote · 2 min · sysadmin
**Steps:** `post('/api/v1/quotes', trip)`

**Expected:**

200. bookable true, needsQuote false, totalPesewas 70400, depositPesewas 70400, balancePesewas 0, balanceDueDate null. One line: F5a, the garden studio, open, startTimes \["14:00"\], "1 room × 1 night", 70400, ownTerms null. policy Day trip with three refund tiers (14 days 100, 7 days 50, 0 days 0). No net rate or markup anywhere

### K2. A team day-out quote needs the host · 1 min · sysadmin
**Steps:** `post('/api/v1/quotes', { theme: 'team-day-out', date: W18, guests: 25 })`

**Expected:** 200, needsQuote true, totalPesewas null, three lines: Group transfer from Accra, Resort day pass with lunch, Volta cruise for the group

### K3. An assistant books: held and no contact back · 3 min · sysadmin
**Steps:** `const b = await book('josh-k3-' + Date.now())`

**Expected:**

201. status awaiting\_payment, holdExpiresAt 15 minutes from now, termsAccepted false, totalPesewas 70400, paidPesewas 0. paymentUrl ends `/booking/SNCH-…?token=…`. Nowhere in it: "Josh test", your email or "Josh console"

### K4. Retry returns the same booking and a changed request is refused · 2 min · sysadmin
**Steps:** `book('josh-k4')` twice, then `book('josh-k4', { guests: 2 })`

**Expected:** First 201, second 200 with the same code (a retry), third 409 "That booking was already sent with different details. Start a new booking to change it."

### K5. Missing key or agent name · 2 min · sysadmin
**Steps:** `book(undefined)`; then `book('josh-k5', { agent: undefined })`

**Expected:** 400 "Send an Idempotency-Key header…"; then 400 "Say who is booking: agent.name, 2 to 60 characters."

### K6. Status by its link and a wrong token · 2 min · sysadmin
**Steps:** Copy K3's `statusUrl` into a private window

**Expected:** The booking as JSON: status awaiting\_payment, termsAccepted false, no contact details. Change one letter of the token: 404

### K7. Paying before agreeing to the terms is refused · 2 min · sysadmin
**Steps:** Open K3's `paymentUrl` and tap Pay

**Expected:** Since #358: Pay doesn't open Paystack until the tick above it is ticked ("Tick the box to agree to the booking terms."); the guest booking plan's section K walks it. K8 still agrees from the console, to check the route itself

### K8. Agree then pay and the status says paid · 4 min · sysadmin
**Steps:** `const p = await post('/api/bookings/' + b.code + '/pay', { token: new URL(b.paymentUrl).searchParams.get('token'), acceptTerms: true })`, then open `p.authorizationUrl` and pay with the test card

**Expected:** 200 with an authorizationUrl for 70400. After paying, K3's statusUrl shows status paid, paidPesewas 70400, termsAccepted true

### K9. The log's lines with no contact details · 2 min · sysadmin
**Steps:** System → Activity, pull the story of K3's code

**Expected:** booking.submitted for K3's code with via agent; booking.terms\_accepted once. No name, phone or email

### K10. Signed out booking is refused until booking opens · 1 min · sysadmin
**Steps:** In a private window (signed out), paste the first block and run `book('josh-k10')`

**Expected:** 403 "Booking opens in February 2027."

### K11. The OpenAPI description shows the booking path · 1 min · sysadmin
**Steps:** Open `/api/v1/openapi.json`

**Expected:** version 1.1.0; paths include /quotes, /bookings and /bookings/{code}; info.description explains quote → book → paymentUrl

### K12. The assistant's token doesn't open the booking page's data · 1 min · sysadmin
**Steps:** fetch('/api/bookings/' + b.code + '?token=' + b.token).then(r => r.status)

**Expected:**

404. The token an assistant keeps reads only the API status (K6); the page link it hands on (K8 uses its token) is the person's

## L. The launch code and where guests came from (#275)

Needs the #275 pull request merged. The guest screens add the code box and read links later, so for now you play the phone from the browser's console: sign in on staging as your sys-admin, open any page, press F12, choose Console (type `allow pasting` if Chrome asks). W20 is a fresh Wednesday at least three weeks ahead. Each booking here uses one of the launch code's 20 uses on staging only. Paste once, with W20's date:

```
const W20 = '2027-04-14'
const post = (path, body) => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(async r => { const j = await r.json(); console.log(r.status, j); return j })
const day = { theme: 'lake-day-out', date: W20, guests: 1, nights: 1, stops: ['senchi-f5a'] }
const book = extra => post('/api/bookings', { ...day, idempotencyKey: crypto.randomUUID(), contact: { name: 'Josh test', email: 'you@example.com' }, acceptTerms: true, ...extra })
```

### L1. The launch code comes off a lake day-out quote · 2 min · sysadmin
**Steps:** `post('/api/plan/quote', { ...day, code: 'launch' })`

**Expected:**

200. pricedTotalPesewas 70400, discountPesewas 15000, totalPesewas 55400, depositPesewas 55400, balancePesewas 0. promo: code LAUNCH, label Launch offer, applied true, left 20 (fewer if the code was used on staging before)

### L2. The launch code on a romantic weekend with a deposit · 2 min · sysadmin
**Steps:** `post('/api/plan/quote', { theme: 'romantic-weekend', date: W20, guests: 2, nights: 2, stops: ['senchi-f3'], code: 'LAUNCH' })`

**Expected:** pricedTotalPesewas 140800, discountPesewas 25000, totalPesewas 115800, depositPesewas 34740, balancePesewas 81060, balanceDueDate a week before W20

### L3. Another occasion says the code doesn't apply · 1 min · sysadmin
**Steps:** `post('/api/plan/quote', { theme: 'graduation', date: W20, guests: 1, nights: 1, stops: ['senchi-f5a'], code: 'LAUNCH' })`

**Expected:** totalPesewas 70400, discountPesewas 0. promo: applied false, reason not\_this\_occasion, message "That code is for another kind of trip, so it doesn't change this one."

### L4. An unknown code · 1 min · sysadmin
**Steps:** `post('/api/plan/quote', { ...day, code: 'NOPE' })`

**Expected:** totalPesewas 70400; promo reason unknown, message "That code isn't one I know. Check the spelling?"

### L5. Book with the code and link tags · 2 min · sysadmin
**Steps:** `const b = await book({ code: 'launch', attribution: { source: 'Instagram', medium: 'paid social', campaign: 'Launch Dec' } })`

**Expected:**

201. totalPesewas 55400, discountPesewas 15000, promoCode LAUNCH, source instagram, medium paid-social, campaign launch-dec; promo applied true

### L6. One use fewer left · 1 min · sysadmin
**Steps:** Run L1 again

**Expected:** The same prices; promo left is one fewer than in L1

### L7. Personal data in tags isn't kept · 2 min · sysadmin
**Steps:** `book({ attribution: { source: 'ama@example.com', campaign: '024 000 0000' } })`

**Expected:** 201 at 70400 (no code), source null, campaign null: personal data isn't kept, and the booking still goes through

### L8. The checkout asks for the discounted total · 2 min · sysadmin
**Steps:** `post('/api/bookings/' + b.code + '/pay', { token: b.token })`

**Expected:** 200 with amountPesewas 55400 and an authorizationUrl: the checkout asks for the discounted total

### L9. The log says the discount with no contact details · 2 min · sysadmin
**Steps:** System → Activity

**Expected:** booking.submitted for L5's code with the discount, GH₵150.00. The code and where they came from are on the booking's page. No name, phone or email

### L10. An expired hold gives its use back · 16 min · sysadmin
**Steps:** Wait 15 minutes without paying L5 and L7 (their holds expire), then run L1 again

**Expected:** promo left is back to what it was in L1: an expired hold gives its use back

## M. Email receipts (#41)

Needs the #41 pull request merged, and one setting on staging first: in Railway, open the site's service → **Variables** → **New Variable**, name `NUXT_PUBLIC_SELLER_NAME`, value `82Brands, Accra` (the seller named on receipts; without it no receipt is sent). Staging sends only to your own address (messages aren't live), so book with your email. W21 and W22 are fresh Wednesdays at least three weeks ahead.

### M1. A receipt after paying in full · 4 min · sysadmin
**Steps:** Card 6: Graduation · W21 · 1 guest · 1 night · `senchi-f5a` → Book, then pay GH₵704.00 with the test card

**Expected:** Within a minute, an email from the site's name. Subject "Receipt: GH₵704.00 paid for SNCH-…". Body: "Thank you. Your payment is in.", then "Booking: SNCH-…, for \<W21>", "Paid: GH₵704.00 by card on \<today>", "Reference: SNCH-…-1", "Paid so far: GH₵704.00 of GH₵704.00", no "Still to pay" line, "Your booking: \<link>", "Sold by 82Brands, Accra." and the site's name

### M2. The receipt's booking link opens the booking · 1 min · sysadmin
**Steps:** Open the email's booking link

**Expected:** M1's booking page opens (no sign-in)

### M3. A receipt after a deposit names what's left and when · 4 min · sysadmin
**Steps:** Card 6: A stay at Senchi · W22 · 2 · 1 · `senchi-f3` → Book, pay the deposit GH₵211.20

**Expected:** Email "Receipt: GH₵211.20 paid for SNCH-…" with "Paid so far: GH₵211.20 of GH₵704.00" and "Still to pay: GH₵492.80 by \<a week before W22>"

### M4. A refund receipt · 5 min · sysadmin
**Steps:** Card 3: refund GH₵50.00 of M1's payment (its reference, amount 5000). Wait for Paystack to process it (card 5 shows refund.processed)

**Expected:** Email "Refund: GH₵50.00 for SNCH-…": "Your refund is on its way.", "Refunded: GH₵50.00 on \<date>, to the card or mobile money account that paid SNCH-…-1", "It can take a few working days…", "Paid in all: GH₵704.00; refunded in all: GH₵50.00"

### M5. The booking's details (JSON) list its receipts · 2 min · sysadmin
**Steps:** Card 6 → Check status on M1, or open `/api/bookings/<code>?token=<token>` from the email's link with `/api` in front of `/booking`

**Expected:** `receipts` lists a payment receipt and a refund receipt, both status sent

### M6. A guest not on the allowlist gets nothing on staging · 4 min · sysadmin
**Steps:** Pay M1's day again from the console as in section K but with `contact: { name: 'Test', email: 'nobody@example.com' }` (a booking for someone not on the allowlist), then pay it

**Expected:** No email arrives anywhere; its booking's `receipts` shows status held

### M7. A phone-only payer gets no email receipt (SMS instead: section N) · 3 min · sysadmin
**Steps:** The same with `contact: { name: 'Test', phone: '024 000 0000' }` and no email

**Expected:** Its `receipts` has no email row. With the SMS settings in Railway it has an sms row (section N); without them, an sms row with status not\_configured

### M8. One receipt per payment · 1 min · sysadmin
**Steps:** Paystack sometimes sends its notice twice: after M1, check your inbox

**Expected:** One receipt per payment, never two

## N. Receipts by SMS (#44, D102)

For sys-admins on staging. Set up first: in Railway (staging) add `NUXT_SMS_PROVIDER=arkesel`, `NUXT_SMS_API_KEY` (from your Arkesel account) and `NUXT_SMS_SENDER_ID` (your registered sender ID, 3–11 letters or digits), and add your own phone to `NUXT_MESSAGES_ALLOWLIST` written as +233… (for example +233241234567). Book in the planner with **only** a phone number and no email, then pay with Paystack's test card or MTN test number. Each SMS costs about GH₵0.05 to 0.06 from your Arkesel balance.

### N1. An allowlisted Ghana number gets the receipt by SMS · 4 min · sysadmin
**Steps:** Book with only your allowlisted phone (write it as 024… or 024 123 4567), pay the deposit

**Expected:** Within a minute your phone gets an SMS from your sender ID: "ShowUpGo: GHS … paid for SNCH-…, ref SNCH-…-1. Paid GHS … of GHS …. GHS … due by …. Sold by …. https://…/booking/SNCH-…?token=…". The link opens the booking. The booking's `receipts` shows channel sms, status sent

### N2. A number not on the allowlist gets nothing on staging · 3 min · sysadmin
**Steps:** Book with a phone **not** on the allowlist (a colleague's, with their permission), pay

**Expected:** No SMS arrives. Railway's log shows `[outbox] sms held, not sent … subject="Receipt for SNCH-…"` with no number in it. `receipts` shows sms, held

### N3. A refund receipt by SMS · 4 min · sysadmin
**Steps:** On N1's booking, refund GH₵50 in System → Payments

**Expected:** An SMS: "… Refund of GHS 50.00 for SNCH-… is on its way to the account that paid SNCH-…-1. It can take a few working days. …"

### N4. One SMS per payment however often Paystack tells us · 2 min · sysadmin
**Steps:** In System → Payments, use **Check status** on N1's payment twice

**Expected:** No second SMS. `receipts` still lists one sms payment receipt

### N5. Without the SMS settings nothing is sent · 3 min · sysadmin
**Steps:** Remove `NUXT_SMS_SENDER_ID` in Railway, restart, then book and pay as in N1

**Expected:** No SMS. `receipts` shows sms, not\_configured. Put the variable back afterwards

### N6. A number outside Ghana gets no SMS yet · 3 min · sysadmin
**Steps:** Book with a UK number (+44…) and no email, pay

**Expected:** No SMS. `receipts` shows sms, not\_configured (no route outside Ghana yet)

### N7. A payer with both email and phone gets the email only · 3 min · sysadmin
**Steps:** Book with your allowlisted phone **and** your email, pay

**Expected:** One email receipt, no SMS. `receipts` lists one row, channel email

### N8. A Telecel or AirtelTigo number and +233 0… typing · 4 min · sysadmin
**Steps:** Add a Telecel (020/050) or AirtelTigo (026/027/056/057) number you own to the allowlist as +233…, book with only that number typed as +233 0 20…, pay

**Expected:** The SMS arrives on that phone. `receipts` shows sms, sent. Then book with a landline (030…): no SMS, `receipts` shows sms, no\_address

## O. The offer code box and where guests came from (#384, D112)

Needs the #384 pull request merged. Until booking opens, only a signed-in sys-admin sees **Book**, so use a Chrome private window (Ctrl+Shift+N) and sign in there when a test says so. W23 is a fresh Wednesday at least three weeks ahead. Amounts were worked out by running the quote engine on staging's Senchi units; each booking here uses one of LAUNCH's 20 uses on staging only. To see what the phone kept: F12 → **Application** → **Local storage** → the site → `senchi:came-from`.

### O1. A campaign link is kept on the phone · 4 min · sysadmin
**Steps:** In a new private window open `<staging>/?utm_source=Instagram&utm_medium=paid social&utm_campaign=Launch Dec`, then sign in as your sys-admin

**Expected:** `senchi:came-from` holds source `instagram`, medium `paid-social`, campaign `launch-dec` and today's date

### O2. A wrong code says so and changes nothing · 2 min · sysadmin
**Steps:** Open `<staging>/plan/lake-day-out?stay=senchi-f5a&date=<W23>&guests=1&nights=1` → **Book** → **Have an offer code?**, type `NOPE`, **Apply**

**Expected:** Under the box: "That code isn't one I know. Check the spelling?" The box has a red border. Total GH₵704, Pay now, in full GH₵704

### O3. LAUNCH on a Lake day-out stay · 2 min · sysadmin
**Steps:** Replace it with ` launch  ` (small letters and a space) → **Apply**

**Expected:** The summary reads Your trip GH₵704, LAUNCH · Launch offer −GH₵150, Total GH₵554, Pay now, in full GH₵554. Under it: "LAUNCH takes GH₵150 off. N left at this price." (N is 20 less the uses on staging). The button says Hold my places and pay GH₵554

### O4. Remove the code · 1 min · sysadmin
**Steps:** **Remove**

**Expected:** Back to Total GH₵704 with no code row, and **Have an offer code?** again. Apply LAUNCH again

### O5. Close and open the sheet: the code stays · 1 min · sysadmin
**Steps:** **Close**, then **Book** again

**Expected:** The code is still on: Total GH₵554

### O6. Book with LAUNCH: Paystack and the booking page · 6 min · sysadmin
**Steps:** Fill in your name and email, tick the terms, **Hold my places and pay GH₵554**, pay with the test card

**Expected:** Paystack asks for GH₵554. Back on the booking page, Pay shows Your trip GH₵704, Code LAUNCH −GH₵150, Total GH₵554, Paid GH₵554. The booking's JSON (put `/api` in front of `/booking` in its link) has promoCode LAUNCH, discountPesewas 15000, source instagram, medium paid-social, campaign launch-dec

### O7. LAUNCH on a Romantic weekend: deposit and balance · 3 min · sysadmin
**Steps:** Open `<staging>/plan/romantic-weekend?stay=senchi-f3&date=<W23>&guests=2&nights=2` → **Book** → apply LAUNCH

**Expected:** Your trip GH₵1,408, LAUNCH · Launch offer −GH₵250, Total GH₵1,158, Pay now (30%) GH₵347.40, The rest by \<a week before W23> GH₵810.60

### O8. LAUNCH on an occasion it isn't for · 2 min · sysadmin
**Steps:** Open `<staging>/plan/graduation?stay=senchi-f5a&date=<W23>&guests=1&nights=1` → **Book** → apply LAUNCH

**Expected:** "That code is for another kind of trip, so it doesn't change this one." Total stays GH₵704

### O9. A later campaign link doesn't replace the first · 2 min · sysadmin
**Steps:** In the same window open `<staging>/?utm_source=whatsapp&utm_campaign=group-plan`

**Expected:** `senchi:came-from` still says instagram, with O1's date: the first link counts for 30 days

### O10. A partner's link and no link · 3 min · sysadmin
**Steps:** In a new private window open `<staging>/?ref=test-weekend-cabins`; then in another new private window open `<staging>/` with nothing after it

**Expected:** The first has source `test-weekend-cabins`, medium `partner`, campaign null. The second has no `senchi:came-from` at all

### O11. A reload keeps the code · 2 min · sysadmin
**Steps:** Open O2's link again, Book, apply LAUNCH, then reload the page (F5) and tap Book

**Expected:** LAUNCH is still on after the reload: Total GH₵554. (Once a booking is made with it, as in O6, the next Book starts without a code.)

## P. What AI assistants bring (#122, D113)

Needs the #122 pull request merged (after #384's). Open **System → AI and agents** as your sys-admin first and note this month's numbers: each test says what goes up by one. PowerShell commands run on your laptop as they are, with your staging address in place of `<staging>`.

### P1. A link from ChatGPT is kept as source chatgpt.com medium ai · 2 min · sysadmin
**Steps:** In a new private window open `<staging>/lake-day-out?utm_source=chatgpt.com`

**Expected:** `senchi:came-from` (F12 → Application → Local storage) holds source `chatgpt.com`, medium `ai`, campaign null

### P2. The visit is counted · 1 min · sysadmin
**Steps:** Refresh System → AI and agents

**Expected:** Visits from assistants: ChatGPT this month is one more than before

### P3. Once a tab · 2 min · sysadmin
**Steps:** In P1's window press F5, then open `<staging>/`

**Expected:** Refresh the System page: ChatGPT's visits haven't changed (one a tab)

### P4. API calls by assistant · 3 min · sysadmin
**Steps:** In PowerShell: `Invoke-WebRequest -Uri "<staging>/api/v1/themes" -UserAgent "Mozilla/5.0 (compatible; ChatGPT-User/1.0; +https://openai.com/bot)"`, then `Invoke-WebRequest -Uri "<staging>/api/v1/themes"`

**Expected:** Calls to the public API: ChatGPT one more, and Other or unnamed at least one more (PowerShell's own)

### P5. A booking an assistant made · 6 min · sysadmin
**Steps:** Section K's console, with `book(crypto.randomUUID(), { agent: { name: 'Claude' } })`

**Expected:** Bookings assistants made: Claude, Bookings one more, Booked unchanged. Pay it through its paymentUrl with the test card, refresh: Booked one more and Booked value up by its total

### P6. A booking from an assistant's link · 6 min · sysadmin
**Steps:** In P1's window sign in as your sys-admin, book the O2 stay (`senchi-f5a`, 1 guest, 1 night) and pay GH₵704

**Expected:** Bookings from assistants' links: ChatGPT, Bookings and Booked one more, Booked value up GH₵704. The booking's JSON has source chatgpt.com, medium ai

### P7. Hidden from everyone but sys-admins · 2 min · sysadmin
**Steps:** Sign in as a host owner (not a sys-admin) and open `<staging>/admin/82brands/system/ai-traffic`

**Expected:** Page not found

## Q. Guests, from the bookings (#383, D128)

Needs the #383 pull request merged. Sign in as a Senchi Retreat member (owner, admin or member) or your sys-admin. Set up first, booking on the site as in section A with `senchi-f5a` on a Lake day-out, 1 guest, 1 night (GH₵704): W24 and W25 are fresh Wednesdays at least three weeks ahead.

- **Guest 1:** book W24 as "Q Test One" with phone `024 555 0101` and your email, and pay GH₵704 with the test card. Book W25 as "Q Test One" with phone `+233245550101` and no email, and pay GH₵704 too.
- **Guest 2:** book W25 as "Q Test Two" with only an email, `qtwo@example.com`, and pay GH₵704.
- **Guest 3:** book W24 as "Q Test Three" with phone `020 555 0303`, and let the 15 minutes run out without paying.

### Q1. Guests lists everyone who booked · 4 min · backoffice
**Steps:** Open **Guests** in the menu (it was Customers)

**Expected:** No "Sample data" label, no Add or Delete buttons. A line of text says everyone who has booked is listed from your bookings. Guests are newest booking first

### Q2. One guest with two bookings · 4 min · backoffice
**Steps:** Find Q Test One

**Expected:** One line, not two: phone +233245550101 and your email; Trips "next \<W24>"; Bookings "2 bookings"; Paid / booked GH₵822 / GH₵822

### Q3. Search by name phone or email · 3 min · backoffice
**Steps:** Type `024 555 0101` in the search box, then `Q Test`, then `qtwo`

**Expected:** The first shows only Q Test One; the second Q Test One and Q Test Two; the third only Q Test Two. Reload: the search box keeps the words, the address bar never shows them

### Q4. Their bookings · 2 min · backoffice
**Steps:** On Q Test One, press **Bookings**

**Expected:** The bookings list opens on All dates, searched by +233245550101, showing both of Q Test One's bookings and nobody else's

### Q5. A guest who gave only an email · 3 min · backoffice
**Steps:** Find Q Test Two

**Expected:** Email only, no phone; "1 booking"; GH₵704 / GH₵704; "next \<W25>". The email opens your mail

### Q6. Places let go at checkout don't count · 4 min · sysadmin
**Steps:** After the 15 minutes, search `Q Test Three`

**Expected:** No guest matches: places let go at checkout don't count

### Q7. Another organisation · 2 min · sysadmin
**Steps:** Switch to the 82Brands organisation and open its Guests

**Expected:** "Guests show here in a host organisation" and no list

## R. A red item on Today is emailed once (#397, D129)

Needs the #397 pull request merged. The emails go to the attention addresses (`NUXT_ATTENTION_EMAILS` in Railway, else the super admins), as money that needs attention does. W26 is a fresh Wednesday at least three weeks ahead.

### R1. A quote request left a day is emailed once · 10 min · sysadmin
**Steps:** On the site, ask for a Team day-out on W26 for 12 people as "R Test" with phone `024 555 0404`; it goes in as a quote request. Wait a day (24 hours)

**Expected:** Home's Quote requests shows it in red, and within two minutes of turning red one email arrives: subject "Show Up And Go: A quote request is waiting (SNCH-…) at Senchi Retreat", body "- SNCH-… · A quote request is waiting: Team day-out · asked \<yesterday's date and time> GMT" with a link to the booking and "Today: \<staging>/admin/senchi". An hour later, still only that one email

### R2. A quote at its last day is emailed within two minutes · 8 min · sysadmin
**Steps:** Open that booking, quote it with the pay-by date set to today, and send it

**Expected:** Within two minutes, one email: "Show Up And Go: A quote is at or past its last day to pay (SNCH-…) at Senchi Retreat", body "- SNCH-… · A quote is at or past its last day to pay: Team day-out · GH₵… · due \<today>". Home shows it in red under Quotes out. No second email for it

### R3. The emails never name the guest · 2 min · sysadmin
**Steps:** Read both emails again

**Expected:** Neither has R Test's name or phone anywhere

## S. What AI assistants bring, on Home (#409, D130)

Run P5 and P6 first, the same day. Home's card **From AI assistants** sits under the chart and counts this host's bookings made in Home's dates: *Made by assistants* (through the public API) and *Sent by assistants* (from an assistant's link). Booked means paid at least the deposit and not cancelled.

### S1. Home counts a booking an assistant made · 4 min · sysadmin
**Steps:** As your sys-admin open `<staging>/admin/senchi` with dates that include P5's day

**Expected:** Made by assistants: at least 1 booking, Claude in the list under it. Before P5 is paid, booked doesn't count it; after, booked is one more and the value goes up by its total

### S2. Home counts a booking from an assistant's link · 3 min · sysadmin
**Steps:** Same Home, after P6

**Expected:** Sent by assistants: one more booking and one more booked than before P6, value up GH₵704, ChatGPT in the list

### S3. Dates with none say so · 2 min · backoffice
**Steps:** Set Home's dates to 1–7 Jan 2026

**Expected:** The card says "No bookings from AI assistants in these dates" and the other cards still load

### S4. Only sys-admins get Visits and API calls · 3 min · backoffice
**Steps:** Sign in as a Senchi owner who isn't a sys-admin and open Home; then as your sys-admin tap **Visits and API calls** on the card

**Expected:** The owner sees the same numbers with no Visits and API calls link; the sys-admin's link opens System → AI and agents

### S5. Signed out gets nothing · 2 min · sysadmin
**Steps:** In PowerShell, signed out: `Invoke-WebRequest -Uri "<staging>/api/host/senchi/assistants?from=2026-12-01&to=2026-12-31"`

**Expected:** Fails with 401

## T. System → Bookings: holds, quotes and how far ahead as settings (#657, D270)

Worked out with `scripts/booking-rules-check.mjs` on the production build, 20 Dec 2026. Needs two-step sign-in on. Put every setting back to its default at the end (T8): the other sections expect 15 minutes, 3 bookings, groups above 10 and 18 months.

The group size and Today's two numbers are a card of their own since #674: back office, section O.

### T1. The page and its defaults · 3 min · sysadmin
**Steps:**
1. In the platform organisation, open **System → Bookings**.

**Expected:** a **Bookings and holds** card with its settings (from #858: **The first day people can book from**, today, 0 to 14 days; from #863: **Same-day bookings close at**, No cut-off, or 06:00 to 23:00), each with "Default …" and its range under it: **Places held while the guest pays** 15 minutes (10 minutes to 30 minutes); **Bookings waiting to be paid per phone or email, on one stop** 3 (1 to 10); **How far ahead people can book** 548 days (30 days to 730 days); **How far ahead departures are made** 120 days (30 days to 730 days); **How far ahead an experience page lists closed dates and changes** 90 days (14 days to 365 days). Below it, **Group size and Today** with three (back office O1). **Review and save** is greyed out and it says "Nothing changed".

### T2. Saving needs two-step sign-in and a reason · 4 min · sysadmin
**Steps:**
1. With two-step sign-in off, set **Places held while the guest pays** to 20, tap **Review and save**, write "Test" and tap **Save**.
2. Turn two-step sign-in on and save again with "Testing T2".

**Expected:** 1: "Not saved" and "Two-step sign-in required". 2: the review lists "Places held while the guest pays: 15 minutes → **20 minutes**"; after **Save**, "Bookings and holds saved"; **History (1)** shows your name, "Testing T2" and "Places held while the guest pays: 15 minutes → 20 minutes". System → Activity has **rules.settings_changed** for rules.booking.

### T3. Bounds, and nothing further ahead than people can book · 3 min · sysadmin
**Steps:**
1. Try to type 9 and 31 in **Places held** and 731 in **How far ahead people can book**.
2. Set **How far ahead people can book** to 100 (departures still 120) and save with a reason.

**Expected:** 1: each field stops at its bound (10, 30, 730). 2: "Not saved": "Departures can't be made further ahead than people can book." Nothing changes until departures are 100 or fewer.

### T4. The new hold time in the terms and on a booking · 4 min · sysadmin
**Steps:**
1. With the hold at 20 minutes (T2), open `<staging>/terms`.
2. In **System → Payments**, card 6, book Lake day-out · W1 · 2 guests.

**Expected:** 1: "When you book, your places are held for 20 minutes while you pay". 2: awaiting\_payment, **Held until** 20 minutes from now. A booking made before T2 keeps its 15 minutes.

### T5. The Book screen open across a change is asked to read the terms again · 5 min · sysadmin
**Steps:**
1. Plan a Lake day-out for 2 on W2 and open **Book**; fill in your name and phone but don't tap Book.
2. In another tab set the hold to 25 minutes and save with a reason; wait 15 seconds.
3. Back on the Book screen, tick the terms and tap **Book**.
4. Reload, open Book again and book.

**Expected:** 3: nothing is booked: "The booking terms changed since this page opened. Reload the page, read them and tick the box again." 4: the Book screen says "I hold your places for 25 minutes." and the booking is made, held 25 minutes.

### T6. A group above the new size asks for a quote · 4 min · sysadmin
**Steps:**
1. In the **Group size and Today** card set **Groups larger than this ask for a quote** to 4 and save with a reason; wait 15 seconds.
2. In card 6, book Lake day-out · W3 · 5 guests; then 4 guests.

**Expected:** 5 guests: status requested, nothing held, **Quote it** shows. 4 guests: awaiting\_payment with its hold.

### T7. How far ahead · 3 min · sysadmin
**Steps:**
1. Set **How far ahead departures are made** to 120 and **How far ahead people can book** to 365, and save; wait 15 seconds.
2. Open the planner for Lake day-out and open the date picker; type a date 400 days ahead in the address (`?date=`).
3. In card 6, book a date 400 days ahead.

**Expected:** 2: the picker stops 365 days from today, and the 400-day date isn't taken. 3: "Plans open up to 12 months ahead."

### T8. Put the defaults back · 2 min · sysadmin
**Steps:** In System → Bookings, in both cards, set every setting back to its default (the "Default …" line under each) and save with "Back to defaults".

**Expected:** History shows the change back; `<staging>/terms` says 15 minutes again, and its version is the one before T2.

### T9. The first day people can book from · 4 min · sysadmin
**Steps:**
1. Open the Stays door: tap the When and who line, then **Pick dates**, and look at the first day that isn't grey. Then the same on a stay's page.
2. In **System → Bookings**, set **The first day people can book from** to 1, save with a reason, and open both again.
3. Open a stay's page with today in the address (`?date=` and today). Put the setting back to 0.

**Expected:** With 0 (the default) today is the first day both calendars allow, and on a Saturday this weekend starts that night. With 1 the first day is tomorrow, both calendars grey today out, and the stay's page with today in its address shows this weekend instead; the planner's When tiles start with next Saturday and an AI agent asking /api/v1 for today is told "Bookings start from tomorrow." (#858, D350). T9 comes after T8 because T8 is the reset the other tests rely on.

### T10. Same-day bookings close at an hour · 6 min · sysadmin
**Steps:**
1. Open a plan for Lake day-out for today and a stay's page with today in its address, and leave both open.
2. In **System → Bookings**, set **Same-day bookings close at** to the hour it is now (Ghana time; between 06:00 and 23:59) and save with a reason. Wait 15 seconds.
3. Open the Stays door, tap the line, **Pick dates**. Then try to book the plan from step 1.
4. As the host, open a request for today made before step 2, **Quote it**, and add a stop.
5. Set it back to **No cut-off**.

**Expected:** 3: today is grey and tomorrow is the first day. The plan can't be booked: "Bookings for today closed at …:00. The first day now is tomorrow." 4: the stop is added and the quote goes. 5: today can be booked again.

### T11. Small refunds: rounded up or left for a person · 3 min · sysadmin
**Steps:** At the bottom of **System → Bookings**, in **Refunds**, under **A refund under GH₵1**, pick "Listed for a person to pay by mobile money" → **Review and save** with a reason. Then put it back.

**Expected:** The default is "Rounded up to GH₵1, and it goes by itself". Both saves show in the card's history with your reason

## U. Launch terms, Paystack's fee and the largest transfer (#659, D272)

Worked out with `scripts/terms-fees-check.mjs` on the production build, 20 Dec 2026. Needs two-step sign-in on. Put both groups back to their defaults at the end (U6): other sections expect 14/7 days, 1.95% and GH₵20,000.

### U1. The two cards and their defaults · 3 min · sysadmin
**Steps:**
1. Open **System → Themes** and scroll to **Launch cancellation terms**.
2. Open **System → Payments**: **Paystack fees and transfers** is under the test console's note.

**Expected:** 1: **Cancelled this many days or more before** 14 days, **…gives back** 100%, **From this many days before** 7 days, **…gives back** 50% ("Closer than that, nothing back"), each with its default and range. 2: **Paystack's fee in Ghana** 195 (Default 1.95% · 0.00% to 5.00%); **The largest payout sent as one transfer** Default GH₵20,000 · GH₵100 to GH₵50,000.

### U2. Launch terms can't beat partners' terms · 3 min · sysadmin
**Steps:** Set **From this many days before** to 5 and save with a reason; then set it back to 7 and the first **…gives back** to 40, and save.

**Expected:** "Not saved": "5 days before, these give back more than partners' default terms let us recover (D9)."; then "Cancelling later can't give back more than cancelling earlier."

### U3. Stricter launch terms reach every page · 5 min · sysadmin
**Steps:**
1. Save 21 days 100%, 10 days 25%, else 0% with a reason; wait 15 seconds.
2. Open `<staging>/terms`, an experience page with no terms of its own (the Lake day-out cruise) and `<staging>/help/can-i-get-my-money-back-if-i-cancel`.

**Expected:** each says "cancel 21 or more days before for a full refund, 10 to 20 days before for 25% back, and no refund within 10 days." A Book screen opened before step 1 is asked to read the terms again.

### U4. A booking keeps the launch terms it was made under · 6 min · sysadmin
**Steps:** With a booking on an occasion with no terms of its own made before U3, and one made after, cancel each as the guest 12 days before the trip (card 6's cancel preview).

**Expected:** the one made before gets half back; the one made after a quarter.

### U5. A new fee reaches a product's price when it's worked out again · 5 min · sysadmin
**Steps:**
1. Set **Paystack's fee** to 300 and **the largest payout** to GH₵500 (50000 pesewas); save; wait 15 seconds.
2. Open a net-rate product (net GH₵300, 15% markup) in Catalogue: note the price preview; save it. Then tick **Work the guest price out again**, say why, and save again (two-step sign-in on).
3. Open **Payouts** with a payout over GH₵500.

**Expected:** 1: the review says "A new fee changes guest prices: each net-rate product's price moves when it is next changed or worked out again on its page…". 2: the line reads "Paystack fee 3%" and the preview GH₵356. The first save leaves guests paying GH₵352; the second makes it GH₵356; a booking made before keeps its total. 3: no **Pay now** on it, and the confirm text says "Above GH₵500, pay by hand."

### U6. Put the defaults back · 2 min · sysadmin
**Steps:** Set both cards back to their defaults (the "Default …" lines) and save with "Back to defaults"; then on U5's product tick **Work the guest price out again**, say why, and save.

**Expected:** the terms say 14/7 days again with their earlier version; the product is GH₵352 again.

## V. A group paying in shares is moved to a dearer day (#965, D393)

One group of three, paid in full by equal shares, as part B of the groups test plan sets up. Move it as the host's owner. For a day that costs more, raise the price of its stop in the catalogue by GH₵20 a person first, and put it back at the end.

### V1. The organiser pays what is more · 10 min · backoffice
**Steps:**
1. Open the booking in Senchi Retreat → Bookings → **Change the date** and pick another day. Read the box, give a reason and move it.
2. Open the group's page as the organiser, then as one of the others. Pay as the organiser.

**Expected:** The box: "The group pays in shares, so one changes:" with the organiser's first name, "pays GH₵60.00 more". Afterwards the booking is booked with GH₵60.00 left. Only the organiser is asked, for GH₵60; the others' shares say Paid. Once it is paid, the booking is paid

### V2. Everyone pays their part · 12 min · backoffice
**Steps:**
1. In Settings → Booking rules → **Group size and Today** choose **Everyone still paying, by their share** and save with a reason. Wait 15 seconds.
2. Raise the price by another GH₵10 a person and move the same booking again.
3. Pay one part, then as the organiser tap **Remind** beside another.

**Expected:** The box lists all three, and their amounts add up to GH₵30.00. Each sees their own part to pay on the group's page. After one part the booking still waits, and the reminder names the balance date if there is one

### V3. A cheaper day · 6 min · backoffice
**Steps:** Lower the price by GH₵5 a person and move it again, with two parts still to pay. Then lower it by GH₵50 a person and try once more. Put the price and the rule back

**Expected:** First: GH₵15.00 comes off the two parts still to pay; whoever has paid keeps their share. Then refused: "The new day costs less than the guest has paid. Keep the price, or cancel with the refund the terms allow."

### V4. Reminded for the new date · 60 min · sysadmin
**Steps:**
1. Use a group that pays by deposit, with two shares paid as deposits and the rest still to pay, on a trip whose balance is due within a week. Wait for the reminder "the rest of your share for the trip on …".
2. Move the booking to a day a few days later whose balance is still due within a week.
3. Wait ten minutes, then ten more.

**Expected:** After 2, each payer with something left gets it again, once, naming the new trip day and the new date the rest is due. Nobody who has paid everything gets one. Nothing more after that

## W. The box for offers, as they book (#1331, D542)

Book signed out, in a private window: a booking made while signed in to the back office keeps no answer. Use your own WhatsApp number. Nothing is sent: the come-back messages are off.

### W1. Booked without it · 5 min · guest
**Steps:**
1. Plan a **Lake day-out** for 2, three weeks or more away, and tap **Book**. Scroll to the boxes.
2. Fill in your name and number, tick the booking terms only, and tap **Hold my places and pay**.

**Expected:** 1: two boxes, both empty. The second is under a line of its own: "Also send me occasional offers on WhatsApp. I can stop them at any time. (Optional)", with a link to the privacy notice that opens beside this page. 2: Paystack opens, as before. Nothing asks about the second box. A funeral weekend's sheet has no second box at all.

### W2. Ticked, with only an email · 4 min · guest
**Steps:** Open the sheet again for another day. Give your name and an email, no number, and tick both boxes. Then add your number, and clear it again. Tap **Hold my places and pay**.

**Expected:** Under the second box: "Add your WhatsApp number above, or I have nowhere to send them." It goes when there is a number and comes back without one. Paystack opens all the same.

### W3. Ticked, then left empty another time · 8 min · sysadmin
**Steps:**
1. In the private window, book another day with your number and both boxes ticked.
2. In **System → Guests and data**, search for that number. Then choose **Download their copy**.
3. Book one more day with your number, with the second box empty, and search again.

**Expected:** 2: that booking says "yes to offers" with today's date, and W1's says "no to offers". In the copy, each of your bookings has `offers` with what you said, when, and the exact words. 3: the newest says "no to offers", and that is the one that counts now.
