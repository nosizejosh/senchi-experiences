# Senchi test plan: guest booking

The guest's side of booking: Book in the planner, contact and terms, paying on Paystack, and the booking page. PR #311 (sections 0, A to E). The server side has its own plan: Senchi test plan: booking and payment. Report failures by number, one line each: `B3 fail · iPhone Safari · stayed on Checking for 2 minutes`.

*Moved word for word from its Claude Doc (first written 6 Dec 2026) on 16 Dec 2026 (#484, D156).*

## 0. Set up

### 0. Set up: signed in as sys-admin; plan for 6 on Anniversary or birthday · 5 min · sysadmin
**Steps:**

- Staging, after the pull request is merged. Booking isn't open to guests yet, so sign in as a sys-admin first (Staff sign in, at the foot of any page), then go back to the guest site in the same browser.
- Paystack is in test mode on staging. Pay with Paystack's test mobile money or test card details on its checkout page; no real money moves.
- Plan used below, unless a test says otherwise: open the planner for **Anniversary or birthday**, keep **Island cruise on the Volta** and one lunch, and set 6 people on a Saturday at least 3 weeks away. Note the total in the bar at the bottom.

## A. The Book sheet

### A1. Book shows for staff · 2 min · sysadmin
**Steps:** With the plan from 0, look at the bar at the bottom.

**Expected:** A **Book** button where "Tell me when booking opens" used to be (**Ask to book** if any stop still says "Price to confirm", or the group is above the host's own size, 10 by default).

### A2. What you're booking · 4 min · sysadmin
**Steps:** Tap Book.

**Expected:** A sheet rises with "Book" above the occasion's name (or your own day's name). Under it: the date and "6 people", each stop with its time and partner, the **Total** (the same as the bar's total), **Pay now (30%)** and **The rest, by** a date 7 days before the trip. Pay now is 30% of the total, rounded up to the pesewa, and the two add up to the total.

### A3. Paying in full · 3 min · sysadmin
**Steps:** Close the sheet. Make a Lake day-out plan with only priced stops and tap Book.

**Expected:** "Pay now, in full" with the whole total, and no "The rest" line.

### A4. The terms · 2 min · sysadmin
**Steps:** Carry on from A3.

**Expected:** The tick box says "I agree to the booking terms: Cancel 14 or more days before for a full refund, 7 to 13 days before for half. No refund within 7 days.", and under it "Sold by 82Brands, Accra; each partner runs their part."

### A5. Missing details · 4 min · sysadmin
**Steps:** Tap **Hold my places and pay** with nothing filled in.

**Expected:** "Tell me your name." Type a name and tap again. Expected: "Give a phone number or an email, so I can send your booking." Type `024 123` as the phone. Expected: "That phone number doesn't look right. Try 024 123 4567 or +44 7700 900123." Type `ama@` as the email with no phone. Expected: "That email doesn't look right."

### A6. Agreeing · 2 min · sysadmin
**Steps:** Fill in the name and a good phone, and leave the box unticked.

**Expected:** "Tick the box to agree to the booking terms."

### A7. Staff note · 1 min · sysadmin
**Steps:** Carry on from A6.

**Expected:** While booking is closed to guests: a grey note "Staff test: booking isn't open to guests yet. You can book because you're signed in as a sys-admin."

### A8. Close · 1 min · sysadmin
**Steps:** Tap Close, or tap the dark area above the sheet.

**Expected:** The sheet closes and your day is as it was.

## B. Paying and coming back

### B1. Hold and pay · 4 min · sysadmin
**Steps:** With everything filled in and ticked, tap **Hold my places and pay GH₵…** (the Pay now amount).

**Expected:** The button says "Holding your places…", then "Opening Paystack…", then Paystack's checkout opens for exactly the Pay now amount.

### B2. Pay with a test method · 5 min · sysadmin
**Steps:** Pay with Paystack's test mobile money.

**Expected:** You come back to `/booking/SNCH-……?token=…`. The heading says "Checking your payment…" with "Paystack is telling me. This page updates by itself.", then, without you tapping anything, changes to "You're booked" (or "Paid. The partner is confirming" when a stop's partner confirms bookings).

### B3. What the page shows · 3 min · sysadmin
**Steps:** Carry on from B2.

**Expected:** "Booking SNCH-……" at the top, the occasion, date and number of people, each stop with its status ("Booked", or "Partner confirms"), the Total, Paid (the Pay now amount), and "Left to pay, by \<date>" with the rest. No name, phone or email anywhere on the page.

### B4. Pay the balance · 5 min · sysadmin
**Steps:** On a booked page with something left to pay, tap **Pay the balance, GH₵…**.

**Expected:** Paystack opens for exactly what's left. Pay it. Expected: back on the page, it changes by itself to "You're booked and paid" with nothing left to pay.

### B5. Paying in full · 5 min · sysadmin
**Steps:** Book the Lake day-out plan from A3 and pay.

**Expected:** After the check, "You're booked and paid" (or "Paid. The partner is confirming"), with no Left to pay line.

### B6. Abandon checkout · 5 min · sysadmin
**Steps:** Book again and, on Paystack's page, close it or press back. Open the booking page's link (Paystack's cancel goes back to it).

**Expected:** "Your places are held for" a countdown under 15:00, and **Pay GH₵…**. Tap Pay. Expected: Paystack opens again for the same amount.

## C. The booking page

### C1. Countdown · 2 min · sysadmin
**Steps:** On a held booking (B6), watch for a minute.

**Expected:** The countdown goes down each second.

### C2. Too late · 18 min · sysadmin
**Steps:** Leave a held booking unpaid for more than 15 minutes, then reload its page.

**Expected:** "Your places were let go", "The time to pay ran out, and nothing was paid.", no Pay button, and a **Plan it again** link back to the occasion's planner.

### C3. A request · 4 min · sysadmin
**Steps:** Book a plan where a stop still says "Price to confirm" (the button says **Ask to book**; the sheet says it's a request and the button **Send my request**).

**Expected:** No Paystack. The booking page says "Request sent", "Your host is pricing the parts that need it…", "Total: Being priced", and no Pay button.

### C4. The link is the key · 3 min · sysadmin
**Steps:** Copy a booking page's address, change one letter of the token and open it.

**Expected:** "Page not found". Open the right address in a private window. Expected: the booking, without signing in.

### C5. The look · 2 min · sysadmin
**Steps:** Carry on from C4.

**Expected:** The booking page uses the occasion's colours (Anniversary or birthday's red buttons; Lake day-out's blue).

### C6. Terms and seller · 1 min · sysadmin
**Steps:** Carry on from C5.

**Expected:** At the foot: the cancellation terms in one line, then "Sold by 82Brands, Accra; each partner runs their part. Keep this page's link: it's how you get back to your booking."

## D. Retries, no signal and changes

### D1. Two taps · 4 min · sysadmin
**Steps:** Fill in the sheet and tap the Hold button twice quickly.

**Expected:** One Paystack checkout. In System → Payments, one booking for it.

### D2. Book again for the same plan · 5 min · sysadmin
**Steps:** After B6 (held, not paid), go back to the planner, tap Book, fill in the same name and phone, tick and submit.

**Expected:** The same booking code as before, and Paystack opens for the same amount; System → Payments shows no second booking.

### D3. No signal · 5 min · sysadmin
**Steps:** Fill in the sheet, turn on airplane mode and tap Hold.

**Expected:** "No signal, so nothing was booked or paid. Try again sends the same booking, so you can't book twice." and the button says **Try again**. Turn airplane mode off and tap Try again. Expected: Paystack opens; only one booking is made.

### D4. A changed plan is a new booking · 4 min · sysadmin
**Steps:** After a booking is held, change the group by one in the planner and book again.

**Expected:** A new booking code.

### D5. Filled up · 6 min · sysadmin
**Steps:** If you can make a stop full on a date (System → Payments card 6, or a partner's capacity), plan that date and book.

**Expected:** "Part of your day just filled up or closed on that date. Change it on your day and try again." and nothing held.

## E. Guests before booking opens

### E1. No Book for guests · 2 min · guest
**Steps:** In a private window (not signed in), open the planner.

**Expected:** "Tell me when booking opens", no Book button.

### E2. Sheet never loads for guests · 2 min · guest
**Steps:** Still signed out, reload the planner.

**Expected:** The page looks and loads as before; nothing about booking appears.

## F. Plan it with your group and the trip card (#287, PR #321)

After the #287 pull request is on staging. Use a booking that is booked (B2 or B5). Do F1 to F3 on an Android phone with Chrome and again on an iPhone with Safari; F4 on a laptop.

### F1. The button · 3 min · sysadmin
**Steps:** On a booked booking page.

**Expected:** A green **Plan it with your group** button with "In WhatsApp, tap + then Event to turn it into an invite." under it. On a held, request or let-go booking (B6, C3, C2), expected: no such button.

### F2. Share with the cover · 5 min · sysadmin
**Steps:** Tap it.

**Expected:** The phone's share sheet opens with a photo. Pick WhatsApp and a chat. Expected: the photo arrives with the text: the occasion and the date, its line ("Mark the date by the water." for Anniversary or birthday), the first stops with their times, "Meet at …" (or "Pick-up at …" with a transfer), and "The plan:" with a link.

### F3. Turn it into an event · 3 min · sysadmin
**Steps:** In that WhatsApp chat, tap + then Event.

**Expected:** WhatsApp's own event form; you can paste the title and date from the message. (This is WhatsApp's, not ours.)

### F4. No share sheet · 3 min · sysadmin
**Steps:** On a laptop, tap the button.

**Expected:** WhatsApp (web or app) opens with the same text, and its link preview shows the cover.

### F5. The trip card · 3 min · guest
**Steps:** Open the link from F2.

**Expected:** "You're invited", the occasion's name, the date, the cover photo, "Meet at …" with the place, **Directions** and **Add to my calendar**, then "The day" with each stop and its time, and **Plan your own day at Senchi**. No name, phone, email, number of people, price or payment anywhere.

### F6. Directions and calendar · 3 min · guest
**Steps:** Tap Directions.

**Expected:** Maps opens at the meeting point. Tap Add to my calendar. Expected: a calendar file that adds each stop at its time.

### F7. Anyone can open it · 2 min · guest
**Steps:** Open the trip card's link in a private window and on another phone.

**Expected:** The same card, without signing in.

### F8. The card can't open the booking · 2 min · guest
**Steps:** Change the card's address from `/t/` to `/booking/` with the same code.

**Expected:** "Page not found". Change one letter after the dot in the card's link. Expected: "Page not found".

### F9. Plan your own · 1 min · guest
**Steps:** Tap Plan your own day at Senchi.

**Expected:** The occasion's page.

## G. Own cancellation terms and the seller (#273, PR #324)

After the #273 pull request is on staging. Signed in as a sys-admin, in Senchi Retreat's back office.

### G1. Enter own terms · 4 min · sysadmin
**Steps:** Catalogue, open **Riverside lunch**. Under **Own cancellation terms**, switch on "This product has its own cancellation terms".

**Expected:** Two steps, 3 days with the partner keeping 0%, and 0 days with the partner keeping 100%; "Guests see: Cancel 3 or more days before for a full refund, and no refund within 3 days." Save. Expected: Saved.

### G2. A missing 0-day step · 2 min · sysadmin
**Steps:** Change the second step's days to 1 and save.

**Expected:** "The cancellation terms need a step for 0 days (the last days before the trip)". Set it back to 0 and save.

### G3. Same days twice · 2 min · sysadmin
**Steps:** Add a step and give it 3 days. Save.

**Expected:** "Each step of the cancellation terms needs its own number of days". Remove it and save.

### G4. The product page · 2 min · guest
**Steps:** Open Riverside lunch's public page.

**Expected:** Under the price and booking boxes: "Cancelling: Cancel 3 or more days before for a full refund, and no refund within 3 days. Sold by 82Brands, Accra; Afrikiko Riverfront runs it."

### G5. A product without own terms · 2 min · guest
**Steps:** Open Island cruise on the Volta's page.

**Expected:** "Cancelling: Cancel 14 or more days before for a full refund, 7 to 13 days before for half, and no refund within 7 days. Your occasion's terms may differ; the Book screen shows yours. Sold by 82Brands, Accra; Dodi World runs it."

### G6. The planner's note · 3 min · guest
**Steps:** Plan Anniversary or birthday with the cruise and Riverside lunch. Under "What happens when you book".

**Expected:** The occasion's terms ("Cancel 14 or more days before for a full refund, 7 to 13 days before for half. No refund within 7 days."), then "Riverside lunch has its own terms: Cancel 3 or more days before for a full refund, and no refund within 3 days."

### G7. The Book sheet · 2 min · sysadmin
**Steps:** Tap Book.

**Expected:** The same two lines by the tick box, and "Sold by 82Brands, Accra; each partner runs their part."

### G8. Switch it off · 3 min · sysadmin
**Steps:** Back in the catalogue, switch the own terms off and save. Reload the product page and the planner.

**Expected:** The lunch shows the launch terms with the "Your occasion's terms may differ" note, and the "has its own terms" line is gone from the planner and the sheet.

### G9. The booking page names the seller · 1 min · sysadmin
**Steps:** Open any booking page.

**Expected:** At the foot: "Sold by 82Brands, Accra; each partner runs their part."

## H. Privacy and booking terms (#54, PR #342)

After the #54 pull request is on staging. Phone and laptop, signed out.

### H1. The footer · 1 min · guest
**Steps:** At the foot of any guest page.

**Expected:** **Privacy** and **Terms** links beside Get the app and Staff sign in, all on one line on a phone.

### H2. The terms page · 3 min · guest
**Steps:** Tap Terms.

**Expected:** A grey "Draft." box at the top saying the terms shown when you book are the ones that apply, then "Booking terms" and these sections: Who you book with, Prices, Booking and paying, If you cancel, If a partner cancels or the weather does, Your booking's link, On the day, Questions and complaints.

### H3. Booking agent · 1 min · guest
**Steps:** Carry on from H2.

**Expected:** Under Who you book with: "82Brands, Accra runs this site and takes your booking and your payment, as the booking agent of licensed local partners…"

### H4. Matches the site · 5 min · guest
**Steps:** Carry on from H3.

**Expected:** 15-minute holds, the deposit and balance, the 4-hour partner answer (7am to 8pm, else 10am next day), late payments refunded in full, "cancel 14 or more days before for a full refund, 7 to 13 days before for half, and no refund within 7 days", and own terms listed on the Book screen. Compare with section A of this plan: nothing should disagree.

### H5. The privacy notice · 3 min · guest
**Steps:** Tap Privacy.

**Expected:** "This site is run by 82Brands, Accra, which books trips as the booking agent of licensed local partners (see the booking terms).", with a working link to the terms, and the sections Tell me when sign-ups, Telling us what you have in mind, Planning on your phone, Bookings, Your booking's link and the trip card, Your choices. Under Bookings: "An AI assistant you use can make the booking for you with the details you give it: we keep the assistant's name with the booking, and you agree to the booking terms and pay on our page yourself."

### H6. Links between them · 1 min · guest
**Steps:** From the terms, tap privacy notice; from the privacy notice, tap booking terms.

**Expected:** Each opens the other.

## I. The trip hub (#114, PR #351)

After #342, #345 and #351 are on staging. The booking page from section B is now the trip hub, at the same link. On a phone unless a test says laptop.

### I1. Held · 3 min · sysadmin
**Steps:** Book as in B1 and, on Paystack, press back so the booking is held (as B6). Open its link.

**Expected:** A coloured pass with "Your places are held · SNCH-……", the occasion, "In N days", and When, Who and Total on the right. Under it, a **Next up** card: "Pay GH₵… to keep your places" (the Pay now amount), "They're held for 14:xx, then go back on sale." with the time counting down, and a Pay button. Then four tabs: The day, Pay, Group, Help.

### I2. After the deposit · 4 min · sysadmin
**Steps:** Tap Pay in Next up and pay with a test method.

**Expected:** Back on the hub, Next up shows "Checking your payment…", then "The partner is confirming" (a stop the partner confirms) or "Pay the rest by \<date>" (all instant) with what's left of the total. The pass shows "Left to pay".

### I3. Tabs · 3 min · sysadmin
**Steps:** Tap each tab.

**Expected:** Only that tab's panel shows. With a keyboard (laptop window narrowed under 1024 px), Tab onto the tabs and press the right and left arrows. Expected: the next or previous tab is chosen and shows.

### I4. The day · 2 min · sysadmin
**Steps:** Carry on from I3.

**Expected:** Each stop with its time and its status ("Booked" or "Partner confirms"), "Meet hh:mm at \<place>" 15 minutes before the first stop (or "Pick-up at 07:00" with a transfer), Directions and Add to my calendar, and "Times are the plan; each partner confirms theirs."

### I5. Pay · 2 min · sysadmin
**Steps:** Carry on from I4.

**Expected:** Total, Paid, Left to pay with its date, and the payment listed as "Deposit · SNCH-…-1" with its amount and date, then "Receipts to download come later."

### I6. Group · 2 min · sysadmin
**Steps:** On a held booking.

**Expected:** "6 people on this booking." and "Once you're booked, you can send the trip to your group from here." On a booked one, expected: the green Plan it with your group button (section F).

### I7. Help · 2 min · sysadmin
**Steps:** Carry on from I6.

**Expected:** "Ask a person on WhatsApp" (opens WhatsApp with a message naming /booking/SNCH-……, without the long token), "Updates about your trip will come on WhatsApp too, once they're switched on.", the cancellation terms with a **Booking terms** link, and "Sold by 82Brands, Accra". No message thread.

### I8. A request and a quote · 4 min · sysadmin
**Steps:** Open a request (C3).

**Expected:** Next up: "Your host is pricing it". When the host sends a quote (Senchi test plan: booking and payment), reload. Expected: "Pay GH₵… by \<date> to book it", the host's note, and a Pay button.

### I9. All paid · 4 min · sysadmin
**Steps:** Pay the balance (B4).

**Expected:** Next up: "Meet hh:mm at \<place>" with "Everything is paid." and a Directions button (or "Pick-up at 07:00" with a transfer).

### I10. Laptop · 2 min · sysadmin
**Steps:** Open the hub on a laptop.

**Expected:** No tabs; two columns, with the pass, Next up and The day on the left and Pay, Group and Help with their headings on the right.

### I11. Let go · 18 min · sysadmin
**Steps:** Leave a held booking for more than 15 minutes and reload.

**Expected:** Next up: "Your places were let go", "The time to pay ran out, and nothing was paid.", and a **Plan it again** button to the occasion's planner.

### I12. Book the same trip again · 6 min · sysadmin
**Steps:** On the same phone, after I11:
1. In the planner put back the same day, people and stops as the booking that was let go. Tap **Book**, give the same name and phone, tick the terms and hold the places.
2. At Paystack go back without paying, and do step 1 once more.

**Expected:** after 1: Paystack opens, and Senchi Retreat's **Bookings** has a new booking beside the one that was let go. After 2, within 15 minutes of step 1: the same new booking, not a third.

## J. No signal and slow 3G (#52, PR #353)

After #353 is on staging. Use a phone. For slow 3G, use a laptop's Chrome: open the developer tools (F12), then the Network tab, and pick **Slow 3G** in the throttling list. Turn on the phone view with the phone-and-tablet icon.

### J1. Book with no signal · 4 min · sysadmin
**Steps:** Fill in the Book sheet and tick the box. Turn on airplane mode, then tap the Hold (or Send my request) button.

**Expected:** At once: "No signal, so nothing was booked or paid. Try again sends the same booking, so you can't book twice." and the button says **Try again**. System → Payments shows no new booking.

### J2. Try again · 3 min · sysadmin
**Steps:** Turn airplane mode off and tap Try again.

**Expected:** Paystack opens (or, for a request, the trip hub). System → Payments shows exactly one new booking.

### J3. The trip hub with no signal · 3 min · sysadmin
**Steps:** Open a booking's hub once with a signal. Turn on airplane mode and reload it (or close the tab and open the link again).

**Expected:** The hub opens, with a grey line at the top: "No signal. This is your trip as it was when you last opened this page; payments and changes show when you're back online." Turn airplane mode off. Expected: the line goes by itself and the hub shows the latest status.

### J4. The trip card with no signal · 3 min · guest
**Steps:** Open a booked trip's card once with a signal. In airplane mode, open it again.

**Expected:** The card, with "No signal. This is the trip card as it was when you last opened it."

### J5. Pay with no signal · 2 min · sysadmin
**Steps:** On a hub with a Pay button, turn on airplane mode and tap Pay.

**Expected:** "No signal. Try again when you're back online." Nothing opens.

### J6. The hub on slow 3G · 5 min · sysadmin
**Steps:** On the laptop with Slow 3G and the phone view, empty the cache (right-click the reload button: Empty cache and hard reload) and open a hub link.

**Expected:** The pass and its heading show within about 3 seconds. The Pay button looks faded for a few seconds, then works.

### J7. A tab tapped early · 3 min · sysadmin
**Steps:** Repeat J6 and tap **Help** as soon as the tabs appear.

**Expected:** The Help panel opens, even before the page has finished loading. Then tap The day. Expected: it switches normally.

### J8. The Book sheet on slow 3G · 4 min · sysadmin
**Steps:** On Slow 3G, open the planner, wait for **Book** to appear and tap it.

**Expected:** The sheet opens within a couple of seconds, and tapping Hold twice makes one booking (as in test D1).

## K. A booking an assistant made (#358)

After #358 is merged. Make the booking as an assistant from the browser's console, as in the [booking and payment plan](booking-payment.md), section K: paste its first block, then run its K3 line. Copy the `paymentUrl` it prints. That's the link an assistant hands the person.

### K1. An assistant's booking: the tick above Pay · 3 min · sysadmin
**Steps:** Open the `paymentUrl` on the phone.

**Expected:** The pass says "Your places are held", and Next up says "Pay GH₵411 to keep your places" with the countdown. Under it: "Before you pay, check the day and agree to the booking terms.", an empty tick box with "I agree to the booking terms: Cancel 14 or more days before for a full refund, 7 to 13 days before for half, and no refund within 7 days.", a **Read the booking terms** link and "Sold by 82Brands, Accra; each partner runs their part.", then **Pay GH₵411**.

### K2. Pay without the tick · 2 min · sysadmin
**Steps:** Tap **Pay GH₵411** without ticking.

**Expected:** Red text under the tick box says "Tick the box to agree to the booking terms.", the box is focused (a screen reader reads that line with it), and Paystack doesn't open.

### K3. Ticked: Paystack opens and the tick is gone after · 5 min · sysadmin
**Steps:** Tick the box and tap Pay again.

**Expected:** Paystack opens for GH₵411. Pay with the test card. Back on the booking page, the tick has gone, and after "Checking your payment…" it says "You're booked" (or "Paid. The partner is confirming" if the stay is on request). Reopen the link: still no tick. The booking and payment plan's K6 status link shows termsAccepted true.

### K4. The tick on a laptop in the Pay column · 3 min · sysadmin
**Steps:** Make another booking (K3's line again) and open its link on the laptop.

**Expected:** The tick sits above the Pay button in Next up, in the left column. Tick and pay behave as in K2 and K3.

### K5. A stop's own terms under the tick · 2 min · sysadmin
**Steps:** In the back office, give a published experience its own cancellation terms (Catalogue, the product, Own cancellation terms), then book it as an assistant with that product's slug in `stops`.

**Expected:** Under the tick: "\<product name> has its own terms:" and that product's terms in one line.

### K6. Keyboard and screen reader · 4 min · sysadmin
**Steps:** On the laptop, use only the keyboard on a fresh assistant booking's link.

**Expected:** Tab reaches the tick box, then Read the booking terms, then Pay. Space ticks the box, and Enter on Pay opens Paystack. With a screen reader, the box reads as "I agree to the booking terms: Cancel 14 or more days…, checkbox, not checked".

### K7. The hold runs out before ticking · 16 min · sysadmin
**Steps:** Open a fresh assistant booking's link and wait 15 minutes without paying.

**Expected:** The pass says "Your places were let go". There's no tick and no Pay.

### K8. A guest's own booking shows no tick · 2 min · sysadmin
**Steps:** Open a booking you made in the planner's Book sheet (section A).

**Expected:** No tick on its booking page: those terms were agreed in the sheet.

## L. How was it? Ratings from guests who went (#742, D334, D335)

After a trip, its booking page asks for stars and a few words for each stop. A product's page shows its rating only once enough bookings have rated it. The tests need trips that have happened, so L1 is on a Friday or Saturday and the rest from the Sunday on. "The walk" is **Guided gorge walk**.

### L1. Trips to rate · 25 min · sysadmin
**Steps:**
1. System → Bookings → **Ratings from guests**: set **Ratings a product needs before guests see them** to 3 (reason "Section L").
2. Book the walk for Saturday four times, 1 person each (A, B, C and D), and once for the Saturday after (E). Pay with the test card and accept each for the partner in Bookings. Keep the five booking links.
3. Cancel D.

**Expected:** 3 is the least that box takes. On the Saturday itself, A's booking page has no **How was it?**

### L2. The card · 3 min · sysadmin
**Steps:** On the Sunday, open A's link on a phone. Then D's and E's.

**Expected:** A: **How was it?** near the top, the walk with five stars, none filled, and "Open until \<30 days after the trip>. Everyone sees a stop's average, on its page and in our lists, once 3 bookings have rated it. It moves a few ratings at a time, so yours is hard to pick out." **Send my rating** can't be pressed yet. D and E have no card.

### L3. Stars and a few words · 4 min · sysadmin
**Steps:** On A, tap the fourth star, write "Atta waited for us. Ring me on 024 123 4567" and send it.

**Expected:** "Thank you, I've got it. You can change it here until the time runs out." The words now read "Atta waited for us. Ring me on [number removed]", with "A person reads your words before they show." under them. The button says **Save my changes**. Reloading keeps it all.

### L4. No signal · 2 min · sysadmin
**Steps:** On A, turn on aeroplane mode, tap the third star and save. Turn the signal back on and reload.

**Expected:** "No signal. Try again when you're back online." After the reload it is still four stars.

### L5. With a keyboard and a screen reader · 4 min · sysadmin
**Steps:** On a laptop, open B's link. Tab to the stars and use the arrow keys, then Tab on and send 5 stars with no words.

**Expected:** The stars are one group named for the walk, read as "1 star" to "5 stars", with a clear ring on the one in focus. It sends.

### L6. Two ratings aren't enough · 2 min · guest
**Steps:** Open `/experiences/test-gorge-walk`.

**Expected:** No stars, no average and no "Guests who went" anywhere on the page.

### L7. The third one · 4 min · sysadmin
**Steps:** Rate C 4 stars, no words. Open the walk's page.

**Expected:** Under its name, "4.3 out of 5, from 3 guests who went". Lower down, **Guests who went**: "4.3 out of 5, from 3 ratings. Only someone who booked it and went can rate it." No words yet, and no name, date or booking.

### L8. The host reads the words · 5 min · sysadmin
**Steps:** Catalogue → **Ratings**. Press **Show the words** on A's.

**Expected:** The tab says "Ratings (1 to read)" and the walk "4.3 out of 5, from 3 ratings. On its page." A's has a "To read" badge; after the press, "On the page". The walk's page now has the words in quotes.

### L9. Changed words wait again · 4 min · sysadmin
**Steps:** On A's booking page change the words to "Atta waited for us, and the view was worth it" and save. Look at the walk's page and the Ratings tab.

**Expected:** The old words are gone from the page, the new ones aren't there, and the tab has 1 to read. The average hasn't changed.

### L10. Kept off the page, with a reason · 4 min · sysadmin
**Steps:** On A's, press **Keep off the page**.

**Expected:** "The stars still count. A low rating or a complaint isn't a reason: answer the guest, and put it right.", and three reasons to choose from. It can't be pressed until one is chosen. Then: "Kept off the page", the reason under the words, 4.3 still on the walk's page, and on A's booking page "Your host has read your words and kept them off the page."

### L11. Leaving a rating out · 5 min · sysadmin
**Steps:** On B's, press **Leave it out**, write "A test booking of ours" and confirm (two-step sign-in must be on). Look at the walk's page, then press **Count it again**.

**Expected:** B's says "Left out of the average by 82Brands: A test booking of ours". With two left the walk's page shows no rating; counted again, 4.3 is back. A host's owner sees no Leave it out button.

### L12. Not asked at all · 4 min · sysadmin
**Steps:** System → Reminders: set **Ask guests how it was** to **Don't ask**. Open A's link. Then set it back.

**Expected:** No **How was it?** card while it's off; back when it's on. Ratings already given stay on the walk's page throughout.

### L13. Put it back · 4 min · sysadmin
**Steps:** Leave out A's, B's and C's ratings ("Test booking"), and set **Ratings a product needs** back to 5.

**Expected:** The walk's page shows no rating.

### L14. Not after a funeral · 8 min · sysadmin
**Steps:** In **Funeral weekend**'s planner take off every stop, the stay too, and add the walk. Book it for the same Saturday as L1, 1 person, pay with the test card and accept it for the partner. On the Saturday, once the walk has started, open its page. On the Sunday open it again, then A's from L1. On the Tuesday open both once more.

**Expected:** The funeral's page never says "Have a wonderful time", "Hope you loved it", "Thank you for coming" or **Plan another trip**. From three hours after the walk starts (by default) it says "Your trip has ended" and "What was booked and paid stays on this page, if you need it." A says "Hope you loved it" and asks **How was it?**; the funeral's page doesn't ask. On the Tuesday A has **Plan another trip**.

### L15. No code to send a friend after a funeral · 6 min · sysadmin
**Steps:** On the Tuesday, in System → Gift cards and codes → **Settings**, switch **Referral codes** on (reason "Section L"). Wait until 20 past the next hour, when codes are made. Open A's page from L1 and the funeral's from L14, and look under **Group** on each. Switch referral codes off again.

**Expected:** A's page has **Send a friend your code** with a code. The funeral's page has no such card and no code anywhere on it.

### L16. A look before and after gives nobody away · 6 min · sysadmin
**Steps:**
1. After L11, with the walk at "4.3 out of 5, from 3 ratings", open its page and the planner's ideas on another phone.
2. Change A's rating to 1 star. Look at both again, and at Catalogue → **Ratings**.
3. Change A's to 5 stars, then to 1 star again, and B's to 4 stars. Look again.
4. Put them back: A 4, B 5. Look at the tab once more.

**Expected:** 2 and 3: the page and the ideas still say 4.3 from 3, however often a guest changes theirs. The Ratings tab has each change at once: after 2, "3.3 out of 5, from 3 ratings. Guests see 4.3 from 3 until 3 more new ratings."; after 3, "3 out of 5, from 3 ratings. Guests see 4.3 from 3 until 3 more new ratings." 4: "4.3 out of 5, from 3 ratings. On its page." The figures move, all together, once three more bookings have rated the walk.

## M. The platform's name (#870)

The platform trades as **Show Up And Go**, **ShowUpGo** where there is little room (D355). Senchi Retreat is a host and keeps its own name. Set `NUXT_PUBLIC_BRAND_NAME`, `NUXT_PUBLIC_BRAND_SHORT`, `NUXT_PUBLIC_BRAND_TAGLINE` (`Have fun`) and `NUXT_PUBLIC_BRAND_TAGLINE_QUIET` (`Be there`) on staging first.

### M1. The header and the browser tab · 3 min · guest
**Steps:** Open the home page, Lake day-out, a stay, Help and Gift cards. Look at the top left of each page and at the browser tab.

**Expected:** The top left has the logo, a green G with a tilted green location pin at its top right and an orange dot under the pin's tip, then "Show Up / And Go" on two lines in black, with no exclamation mark after "Go", then beside them two dots, orange over green, and "Have fun" in green, on a phone and on a laptop. The name is whole and nothing touches the heart. On a phone the WhatsApp button says **Ask**, or shows its icon alone on the smallest. Tabs that carry the site's name say it once: "Help · Show Up And Go", "Gift cards · Show Up And Go". "Senchi Experiences" is nowhere. "Senchi and the Volta, Ghana" is still above the home page's question.

### M2. A text message · 6 min · guest
**Steps:** Book and pay a deposit with a phone number on the allowlist, as in section B.

**Expected:** The text starts "ShowUpGo: " and says "Sold by" with the seller's name, not the platform's.

### M3. Add to my calendar · 3 min · guest
**Steps:** Plan a Lake day-out, tap **Add to my calendar** and open the file on your phone.

**Expected:** Each stop's note starts "Planned on Show Up And Go."

### M4. Share a list · 2 min · guest
**Steps:** Save two things to a list, open **Saved** and share the list by WhatsApp.

**Expected:** The message reads: My list "<the list's name>" on Show Up And Go: and the link.

### M5. The logo on a funeral page · 2 min · guest
**Steps:** From the home page open Funeral weekend, then go back to the home page and open Lake day-out.

**Expected:** On Funeral weekend the logo is calm: the same G, pin and dot, all in black, and the line beside the name is "Be there" in grey. On the home page and Lake day-out it is green and orange, with the pin and the dot, and the line is "Have fun". Nothing in the header jumps as the page loads.

### M6. The icon · 3 min · guest
**Steps:** If the site says a new version is ready, tap **Refresh** first. On a laptop look at the browser tab in a private window. On a phone tap **Get the app** and add it to the home screen (remove the old one first).

**Expected:** The tab and the home screen show a white G and a white location pin with a yellow dot between them, on green, and the phone's label is **ShowUpGo**. Neither the G nor the pin is cut off by the phone's rounded or circular shape.

### M7. The line in emails · 10 min · guest
**Steps:** Only where WhatsApp is on (System → WhatsApp): without it, these emails aren't sent. Use an address on the test list (`NUXT_MESSAGES_ALLOWLIST`). Book and pay a Lake day-out, have the partners accept it, and wait for "You're booked". Do the same for Funeral weekend: 82Brands sends its quote first. Look at the last line of each email, and of each receipt.

**Expected:** "You're booked" for Lake day-out ends "Show Up And Go: Have fun", and for Funeral weekend "Show Up And Go: Be there". The receipts end with "Show Up And Go" alone.

## N. The app on your phone (#980)

You need a phone. The card shows only on phones, only when the app isn't on it yet, and not again after **Not now**: to see it again, clear the browser's data for the site. Uninstall ShowUpGo first (Android: hold the icon, **Uninstall**).

### N1. Once booked, on Android · 8 min · guest
**Steps:**
1. In Chrome on the phone, book and pay a deposit as in section B, and stay on the booking page.
2. Read the page for half a minute, then tap **Add to home screen** on the card.
3. Open ShowUpGo from the home screen.
4. Close the app, turn on flight mode and open it again.
5. Signal back on: in Chrome, open an older booking's page if you have one, then the app.

**Expected:** 1: under **Next up**, a card "Your trip, one tap away" with the icon in a yellow pocket. Nothing jumps as the page loads. 2: Chrome asks to install; say yes, and it says "Done. ShowUpGo is on your home screen." and the card goes. (Tapped sooner, it may show "Two taps in your browser" instead: follow them.) 3: it opens on the booking, full screen, with no card and no **Get the app**. 4: the booking again, with a line saying there is no signal. 5: still the trip to come, not the old one.

### N2. A plan you come back to · 6 min · guest
**Steps:**
1. On an Android phone with no ShowUpGo, open Lake day-out's planner, take a stop off and scroll to the end.
2. Close the tab, open the same planner again and scroll to the end.
3. Tap **Add to home screen** and open the app.

**Expected:** 1: no card. 2: after "What happens when you book", a card "Keep this plan in your pocket". 3: it opens on your plan as you left it.

### N3. On an iPhone · 10 min · guest
**Steps:**
1. In Safari, start at the home page and tap through to Lake day-out and its planner. Do the rest of N2's first two steps, then tap **Add to home screen**. Follow the three steps with the sheet open.
2. Open ShowUpGo from the home screen. Change how many of you there are, close it and open it again.
3. In Safari, open a paid booking's page, tap **Add to home screen** on its card and follow the steps. Open the new icon.
4. Close it, turn on flight mode and open both icons again.

**Expected:** 1: "Three taps on iPhone": the three dots, Share, Add to Home Screen. 2: your plan, with your change kept. 3: it opens on the booking. 4: the booking and the plan open again; the plan shows no price until the signal is back.

### N4. Not now · 3 min · guest
**Steps:** On a booking's page tap **Not now**. Reload. Then open a plan you have come back to (N2).

**Expected:** The card goes and doesn't come back on the booking. The plan still offers its own. **Get the app** is still at the bottom of both.

### N5. The icon taken off · 4 min · guest
**Steps:** On Android with ShowUpGo installed, hold its icon and choose **Remove** (not Uninstall). Open the site in Chrome, scroll to the bottom and tap **Get the app**.

**Expected:** "It's still on this phone.", how to drag it back from the full list of apps, and to uninstall it if the old icon shows. There is no card on a booking.

### N6. A funeral and a laptop · 4 min · guest
**Steps:** On a phone, come back to a Funeral weekend plan you changed. Then open any paid booking on a laptop.

**Expected:** No card on either. (Once booked, a funeral's card on a phone says "Keep the plan on your phone", with no picture.)

### N7. The settings · 5 min · sysadmin
**Steps:** System → Planner → **The app on the home screen**: set **Show the card** to **Once booked only**, with a reason. On a phone, reload a plan you came back to and a paid booking. Then **Never**. Put it back.

**Expected:** With the first, only the booking has the card. With **Never**, neither does, and **Get the app** is still at the bottom.
