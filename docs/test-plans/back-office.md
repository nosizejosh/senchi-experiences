# Senchi test plan: back office

Dec 15, 2026 @Josh

Tests for the back office's Home (its figures and Needs doing), Bookings and one booking's page (#45, D104). Report failures by number (B3, D5).

*Moved word for word from its Claude Doc on 16 Dec 2026 (#484, D156).*

## 0. Set-up

Run on the test site after #45 is merged. "Today" below means the day you test. Dates on screen are shown as YYYY-MM-DD.

### 0. Make the test data (about 25 minutes) · 25 min · backoffice
**Steps:**

1. Accounts:
   - an **owner** of the test host organisation (Senchi Retreat on the test site), with two-step sign-in on (Settings → Security);
   - a second account that the owner invites as a **Member** (Settings → Members).
2. In the back office as the owner, Catalogue: **make sure one published experience is On request. Note its name; E uses it. Make R1 and R2 between 07:00 and 15:00, so the partner has 4 hours to answer (D8).**
3. In a signed-out browser, book these on the guest site. Use these names so you can find them again; pay with Paystack's test card or test mobile money (see [Senchi test plan: guest booking](guest-booking.md)):
   - **Q1:** Team day-out, 4 weeks from today, 18 people. Name "Ama Test", phone 0244123456. It sends a quote request.
   - **Q2:** Team day-out, 5 weeks from today, 12 people. Name "Kojo Test", email kojo.test@example.com.
   - **D1:** Anniversary or birthday, 10 days from today, 2 people, one stop you can book at once. Name "Yaw Test", email yaw.test@example.com. Pay the deposit only.
   - **T1:** Anniversary or birthday, tomorrow, 2 people, one stop you can book at once. Name "Akosua Test", phone 0551234567. Pay in full.
   - **R1:** Anniversary or birthday, 3 weeks from today, 2 people, with the On request stop from step 2. Name "Kwame Test", phone 0201234567. Pay.
   - **H1:** Anniversary or birthday, 3 weeks from today, 4 people. Name "Nana Test", email nana.test@example.com. Press Pay, then stop on Paystack's page without paying. Do this last, just before A1: its places are let go after 15 minutes.
4. Write down each booking's code (SNCH-…). The guest's page shows it.

## A. Home: what needs doing

As the owner, phone and laptop. **Back office → Home, under the four cards.**

### A1. The six lists · 2 min · backoffice
**Steps:** Open Home, the first item in the menu.

**Expected:** Under the cards, "Needs doing" with six boxes in this order: Waiting on a partner, Quote requests, Quotes out, Balances coming due, Paying now, Today and tomorrow. A box with rows shows how many; an empty box says why ("No one is waiting for a quote."). The top line reads "Nothing is late." with an **All bookings** link.

### A2. Quote requests · 2 min · backoffice
**Steps:** Carry on from A1.

**Expected:** Q1, then Q2 (oldest first). Each reads "Team day-out SNCH-…" and under it, for Q1, "Ama Test · 18 guests · (Q1's date) · asked 12 min ago" (your minutes). A request made under a minute ago says "asked just now".

### A3. Waiting on a partner · 2 min · backoffice
**Steps:** Carry on from A2.

**Expected:** R1's On request stop by name, then "Kwame Test · 2 guests · (R1's date) · 3 h 40 min left". The partner has 4 hours from paying between 07:00 and 20:00, or until 10:00 the next morning when paid later; the time left counts down from there.

### A4. Balances coming due · 2 min · backoffice
**Steps:** Carry on from A3.

**Expected:** D1 as "GH₵… left": the same figure as **Left to pay** on D1's page. Under it: "Yaw Test · 2 guests · (D1's date) · due (3 days from today)".

### A5. Paying now · 2 min · backoffice
**Steps:** Within 15 minutes of H1's Pay.

**Expected:** "Anniversary or birthday · GH₵(H1's total)", then "Nana Test · 4 guests · (H1's date) · places let go in 9 min" (your minutes).

### A6. Today and tomorrow · 2 min · backoffice
**Steps:** Carry on from A5.

**Expected:** "Tomorrow · Anniversary or birthday", then "Akosua Test · 2 guests · (tomorrow) · (T1's stop)". Q1, Q2 and D1 are not in it.

### A7. A row opens its booking · 1 min · backoffice
**Steps:** Tap Q1.

**Expected:** Q1's page, headed "Ama Test · SNCH-…".

### A8. It keeps itself up to date · 4 min · backoffice
**Steps:** Leave Home open for 2 minutes without touching it.

**Expected:** A2's and A5's minutes change by themselves. The refresh button beside "Needs doing" does it at once. Once H1's 15 minutes pass, H1 leaves Paying now.

### A9. A quote request turns red after 24 hours · 3 min · backoffice
**Steps:** Come back more than 24 hours after making Q2, without quoting it.

**Expected:** Q2's row is red with an alarm clock, "asked 24 h ago" or more. The top line reads "1 thing is late." in red. (Leave Q2 unquoted until then.)

### A10. A member sees the same · 3 min · backoffice
**Steps:** Sign in as the member.

**Expected:** The same lists and rows as A1 to A6.

### A11. Partners see no bookings · 3 min · backoffice
**Steps:** Sign in as a partner organisation's member (Dodi World on the test site), or switch to it.

**Expected:** No Bookings in its menu. Its Home has no cards or lists, only "Bookings, guests and money show here in a host organisation." Typing /admin/senchi/bookings sends you to your own organisation's Home.

## B. Finding a booking

As the owner. Back office → **Bookings**.

### B1. Upcoming, soonest first · 3 min · backoffice
**Steps:** As this section says above.

**Expected:** T1 first, then D1, then R1 and H1, Q1 and Q2 last. Each row shows the guest's name with "SNCH-… · occasion" under it, the day and guests ("(date) · 2"), a coloured status, and **Paid / total**. Statuses: T1 "Paid", D1 "Booked, balance to come", R1 "Waiting on a partner", H1 "Paying now" ("Let go" after 15 minutes), Q1 and Q2 "Wants a quote".

### B2. Paid against the total · 2 min · backoffice
**Steps:** Carry on from B1.

**Expected:** T1 shows the same amount twice. D1 shows its deposit against its total. Q1 and Q2 show "GH₵0.00 / —": no total until they're quoted.

### B3. By code · 1 min · backoffice
**Steps:** Type T1's code.

**Expected:** Only T1. Lower case finds it too.

### B4. By name · 1 min · backoffice
**Steps:** Type "ama test".

**Expected:** Only Q1.

### B5. By phone · 2 min · backoffice
**Steps:** Type 0244123456, then +233244123456.

**Expected:** Q1 both times. Fewer than 6 digits finds nothing by phone.

### B6. By part of the email · 1 min · backoffice
**Steps:** Type "kojo.test@".

**Expected:** Only Q2.

### B7. Nothing found · 1 min · backoffice
**Steps:** Type SNCH-ZZZZZZ.

**Expected:** "No booking matches."

### B8. By status · 2 min · backoffice
**Steps:** Clear the search. Pick "Wants a quote".

**Expected:** Q1 and Q2, and no others of yours. **Still open** lists everything not yet done, cancelled, refunded or let go.

### B9. Past and all dates · 2 min · backoffice
**Steps:** Pick Past.

**Expected:** None of today's bookings, newest first. All dates shows them all.

### B10. Filters survive a reload · 3 min · backoffice
**Steps:** Search "test", pick "Wants a quote", then reload.

**Expected:** The address shows the status and dates but not the word "test" (a search can be a guest's name or phone, and stays out of browser history). After the reload the box still says "test" with the same rows: the tab keeps it. The same address in a new tab opens with the status picked and the search empty.

### B11. Phone size · 3 min · backoffice
**Steps:** On a phone, B1 and B3.

**Expected:** One column. Under each name and code: the status, the day and guests, and paid / total. Nothing runs off the right edge.

## C. One booking

Tap a booking in Today or Bookings.

### C1. The page, as the owner · 2 min · backoffice
**Steps:** Open D1.

**Expected:**

- the heading reads "Yaw Test · SNCH-…", and the browser tab "Booking SNCH-…" with no name;
- under it, "Booked, balance to come" and "Anniversary or birthday · (D1's date) · 2 guests".

### C2. Stops · 1 min · backoffice
**Steps:** Carry on from C1.

**Expected:** Each stop with its day and time, "2 people", who runs it, a "Confirmed" badge and its price.

### C3. Money · 2 min · backoffice
**Steps:** Carry on from C2.

**Expected:**

- Total, Paid (the deposit) and Left to pay, adding up;
- the payment as "Deposit · SNCH-…-1" with "received · card" (or mobile money) and when;
- the terms' name ("Standard").

### C4. History · 2 min · backoffice
**Steps:** Carry on from C3.

**Expected:** Newest first, under the day, with the time: Confirmed, Payment received, Checkout opened, Booked, with the receipts among them. Statuses read in words ("from: Paying now"), not codes like awaiting\_payment. No phone number or email appears in the history.

### C5. Guest · 1 min · backoffice
**Steps:** Carry on from C4.

**Expected:** "Yaw Test" and yaw.test@example.com. The email opens your mail app. No WhatsApp button (D1 has no phone); **Copy their link** is there.

### C6. Copy their link · 3 min · backoffice
**Steps:** Press it, then paste the link into a private window.

**Expected:** "Guest link copied". The link opens D1's guest page, where the balance can be paid, without signing in.

### C7. WhatsApp · 3 min · backoffice
**Steps:** Open T1. Press **WhatsApp the guest**.

**Expected:** WhatsApp (or WhatsApp Web) opens a chat with +233551234567 and a ready message: "Hello Akosua, here is your booking SNCH-… for (tomorrow): (the link)". Don't send it unless the number is yours.

### C8. Phone call · 2 min · backoffice
**Steps:** On a phone, tap T1's number.

**Expected:** The phone offers to call +233551234567.

### C9. As a member · 3 min · backoffice
**Steps:** Sign in as the member and open T1.

**Expected:**

- the same stops, money, history, name, phone and email;
- no WhatsApp the guest, Copy their link or Cancel the booking.

### C10. Not found · 1 min · backoffice
**Steps:** Change the address to a code that doesn't exist (SNCH-ZZZZZZ).

**Expected:** "No such booking here". The same for a real booking of another host.

### C11. Back · 1 min · backoffice
**Steps:** Press **Bookings** at the top right.

**Expected:** The list, with your last search still in the box (this tab keeps it).

## D. Quotes

As the owner, on Q1, then Q2. Amounts below are for 3 stops. With a different number of stops, the total is 1,500 times the number of stops, and the deposit is half of it.

### D1. A request · 3 min · backoffice
**Steps:** Open Q1.

**Expected:**

- "Wants a quote"; each stop has a "To price" badge and — for its price;
- a **Build the quote** box saying "Team quote: 50% deposit, the rest 7 days before";
- one cedi box per stop. A stop already priced in the catalogue starts at that price for 18 people; a group-priced one starts empty;
- **Pay by** set to a week from today;
- while any stop is empty: "Price every stop to see the total and the deposit. Use 0 for a stop that's included."

### D2. A stop left empty · 2 min · backoffice
**Steps:** Clear one stop's box, then press **Save the quote**.

**Expected:** "Price every stop" with "Still to price: (that stop)". Nothing is saved and the status stays "Wants a quote".

### D3. The total and deposit · 2 min · backoffice
**Steps:** Enter 1500 in every empty stop.

**Expected:** "Total GH₵4,500.00", then "Deposit GH₵2,250.00, then GH₵2,250.00 by (Q1's date less 7 days)". A stop that started at a catalogue price and is now different shows a box asking why (D9).

### D4. Pay by limits · 2 min · backoffice
**Steps:** Open the Pay by calendar.

**Expected:** Days before today and after Q1's date can't be picked.

### D5. Save it · 3 min · backoffice
**Steps:** Type the note "Bus leaves Accra Mall at 07:00." and press **Save the quote**.

**Expected:**

- "Quote saved" with "The guest sees it from their link: send it on WhatsApp or copy it.";
- the status is "Quoted", and each stop shows "Quoted" and GH₵1,500.00;
- the box is now **Change the quote**, with a **Save changes** button;
- History adds "Quote saved by (you)", with the total, deposit and pay-by date.

### D6. WhatsApp the quote · 2 min · backoffice
**Steps:** Press **Send the quote on WhatsApp**.

**Expected:** A chat with +233244123456 and "Hello Ama, here is your quote for (Q1's date): GH₵4,500. Pay the deposit of GH₵2,250 by (pay-by date) to book it: (the link)".

### D7. What the guest sees · 3 min · backoffice
**Steps:** Open the link in a private window.

**Expected:** "Your price is ready", Total GH₵4,500 (whole cedis on guest pages), "Pay GH₵2,250 by (pay-by date) to book it", "From your host: “Bus leaves Accra Mall at 07:00.”", and each stop marked "Priced" (guests see the total, not each stop's price).

### D8. Home · 2 min · backoffice
**Steps:** Carry on from D7.

**Expected:** Q1 has left Quote requests. In Quotes out it reads "Team day-out · GH₵4,500.00", then "Ama Test · 18 guests · (Q1's date) · pay by (pay-by date)".

### D9. A changed price needs a reason · 5 min · backoffice
**Steps:** On Q1, change one stop to 1200.

**Expected:**

- a box under it: "Why GH₵1,200.00, not GH₵1,500.00?";
- **Save changes** with it empty: "Say why the price changed" and nothing saved;
- type "Coach hire went up" and save: "Quote updated"; the total is GH₵4,200.00, the deposit GH₵2,100.00;
- History adds "Quote changed" and "Price changed" with "from: GH₵1,500.00 · to: GH₵1,200.00 · why: Coach hire went up";
- the guest's link (reload D7) shows Total GH₵4,200 and "Pay GH₵2,100".

### D10. Its last day turns red · 3 min · backoffice
**Steps:** On Q1, set Pay by to today and save.

**Expected:** On Home, Q1's Quotes out row is red with an alarm clock and "last day to pay is today", and the top line counts it as late. The next day, before the site lets it go, it reads "past its last day".

### D11. A trip under a week away · 6 min · backoffice
**Steps:** Make **Q3** on the guest site: Team day-out, 5 days from today, 12 people. Open it.

**Expected:**

- Pay by starts on Q3's own date;
- with every stop at 1500: "Total GH₵4,500.00", then "Paid in full now: GH₵4,500.00" (no deposit when the balance would already be due);
- after saving, the WhatsApp message says "Pay it in full by (date)".

### D12. The guest pays · 5 min · backoffice
**Steps:** From Q1's link, pay the deposit with the test card.

**Expected:**

- Q1 reads "Booked, balance to come" and is no longer in Quotes out;
- Paid shows GH₵2,100.00 and Left to pay GH₵2,100.00;
- no Build or Change the quote box.

### D13. Phone size · 4 min · backoffice
**Steps:** Do D3 and D9 on a phone.

**Expected:** Each stop's name above or beside its box, the reason box full width under it, nothing cut off; the total box under Pay by.

## E. Partner answers

As the owner. You need R1, plus **R2**: made like R1, with the name "Kofi Test" and phone 0209876543, and paid. R1 and R2 are 3 weeks away, so the guest pays a 30% deposit.

### E1. A stop waiting on its partner · 2 min · backoffice
**Steps:** Open R1.

**Expected:**

- "Waiting on a partner";
- the On request stop shows "Asked", with **Partner said yes** and **Partner said no** under it;
- other stops show "Confirmed" and no buttons.

### E2. Yes · 3 min · backoffice
**Steps:** Press **Partner said yes**.

**Expected:**

- "(stop): partner said yes";
- the stop shows "Confirmed" and the buttons go;
- the status is "Booked, balance to come";
- History adds "Partner said yes by (you)";
- on Home, R1 has left Waiting on a partner.

### E3. No asks first · 2 min · backoffice
**Steps:** Open R2 and press **Partner said no**.

**Expected:**

- a box: "Did the partner say no to (stop)?" and "A no cancels the whole booking.";
- "Everything paid, GH₵(R2's deposit), goes back to the guest through Paystack. This can't be undone."
- **Keep waiting** closes it with nothing changed: R2 is still "Waiting on a partner".

### E4. No · 4 min · backoffice
**Steps:** Press **Partner said no** again, then **Yes, cancel and refund**.

**Expected:**

- "(stop): partner said no" with "The booking is cancelled and everything paid goes back.";
- the status is "Cancelled", or "Refunded" once Paystack confirms;
- Money shows the deposit as "Refund on its way", then "Refunded";
- History adds "Partner said no" and the refund;
- R2 is in neither Home list, and B8's "Still open" no longer lists it.

### E5. No answer in time · 240 min · backoffice
**Steps:** Book and pay **R3** like R1 (name "Esi Test"), between 07:00 and 15:00, and don't answer.

**Expected:**

- Home shows the stop with "Esi Test · 2 guests · (date) · 3 h 59 min left";
- a minute or two after the 4 hours, R3 is "Cancelled" and refunded in full;
- History reads "Partner didn't answer in time";
- R3 has left Waiting on a partner.

### E6. Saying no needs two-step sign-in · 8 min · backoffice
**Steps:** Ask the owner to make the member an **Admin** (Settings → Members). As that admin, without two-step sign-in, book and pay another R booking, open it, press Partner said no and confirm.

**Expected:** "Not recorded" with "Turn on two-step sign-in in Settings → Security before a decline refunds a guest". The booking doesn't change. With two-step sign-in on, the same press works as in E4.

## F. Cancelling

As the owner, with two-step sign-in on. The amounts assume D1's and T1's stops have no cancellation terms of their own; those that do keep what their own terms say. Standard terms: a full refund 14 or more days before, half 7 to 13 days before, nothing within 7 days. What's kept never exceeds what was paid.

### F1. The guest asked, 10 days out · 3 min · backoffice
**Steps:** Open D1 and press **Cancel the booking**.

**Expected:**

- a box "Cancel this booking" with "The guest asked to cancel" picked;
- "Refund GH₵0.00 · kept GH₵(D1's deposit)", then "10 days before the trip; the cancellation terms apply." Half the total is kept, which is more than the 30% deposit, so nothing goes back;
- "Cancelling needs two-step sign-in. Refunds go back through Paystack and can't be undone."

### F2. Full refund asks why · 2 min · backoffice
**Steps:** Pick **Full refund**.

**Expected:**

- "Refund GH₵(D1's deposit) · kept GH₵0.00", "10 days before the trip; everything paid goes back.", and "GH₵(deposit) back on SNCH-…-1";
- a box "Why does everything go back?". **Cancel the booking** stays greyed out until it has at least 3 characters.

### F3. Keep the booking · 1 min · backoffice
**Steps:** Press **Keep the booking**.

**Expected:** The box closes and D1 is unchanged.

### F4. One day out · 2 min · backoffice
**Steps:** Open T1, press Cancel the booking, and leave "The guest asked to cancel".

**Expected:** "Refund GH₵0.00 · kept GH₵(T1's total)" and "1 day before the trip; the cancellation terms apply." No reason box. Press Keep the booking.

### F5. Cancel with a full refund · 4 min · backoffice
**Steps:** On D1, pick Full refund, type "Boat operator cancelled for the weather" and press **Cancel the booking**.

**Expected:**

- "Booking cancelled" with "GH₵(deposit) is going back to the guest.";
- the status is "Cancelled", then "Refunded" once Paystack confirms;
- Money shows the refund under the payment, "booking cancelled: on its way" then "paid back", and Left to pay shows —;
- History adds "Cancelled by (you)" with "why: full refund", and "Terms set aside" with your reason;
- no Cancel the booking button any more;
- D1 has left Home's Balances coming due.

### F6. A quote request · 3 min · backoffice
**Steps:** On Q2 (unpaid), Cancel the booking.

**Expected:**

- the box shows "Refund GH₵0.00 · kept GH₵0.00";
- after cancelling, "Booking cancelled" with "Nothing to refund.";
- Q2 has left Quote requests.

### F7. A sys-admin without two-step sign-in · 5 min · sysadmin
**Steps:** Sys-admin only: as a sys-admin without two-step sign-in, open another paid booking of the host and cancel it.

**Expected:** "Not cancelled" with "Turn on two-step sign-in in Settings → Security before a cancellation refunds a guest". The booking doesn't change.

## G. Home's figures

As the owner. Back office → **Home**, the four cards at the top, then the chart and Latest bookings at the bottom. The figures are worked out on the server; you check that they move by exactly what you add.

### G1. The cards · 2 min · backoffice
**Steps:** As this section says above.

**Expected:** The date picker shows the last 14 days and "Daily". Four cards: Bookings, Guests, Money collected (in GH₵) and Money needs attention. On a laptop each card says what it counts. Write down the four numbers.

### G2. One more booking · 8 min · backoffice
**Steps:** On the guest site, book **G0**: Anniversary or birthday, 12 days from today, 3 people, one stop you can book at once. Name "Ekow Test", email ekow.test@example.com. Pay the deposit. Reload Home.

**Expected:** Bookings is one more than in G1, Guests three more, and Money collected is up by exactly the deposit you paid. Money needs attention is unchanged.

### G3. Places let go don't count · 18 min · backoffice
**Steps:** Start another booking and leave it at Paystack's page for 16 minutes, then reload Home.

**Expected:** Bookings and Guests are as in G2.

### G4. The chart · 2 min · backoffice
**Steps:** Carry on from G3.

**Expected:** The chart's title figure equals the Money collected card, and today's point is up by G0's deposit. Hovering a point shows its date and GH₵ amount.

### G5. Weeks and months · 2 min · backoffice
**Steps:** Pick a range of over a month.

**Expected:** The second picker offers Weekly and Monthly. Weekly points read "week of (a Monday)"; the chart's total still equals the card.

### G6. Change against the days before · 4 min · backoffice
**Steps:** Pick a range that ends today, then one of the same length just before it.

**Expected:** A card's badge in the first range shows the change in percent against the second (for example 2 bookings now against 1 before shows +100%). A card with nothing before shows no badge.

### G7. Latest bookings · 2 min · backoffice
**Steps:** Carry on from G6.

**Expected:** G0 at the top, then the others newest first: code, day, status, the guest's name and the total. No phone or email anywhere. Tapping the code opens the booking.

### G8. Phone size · 3 min · backoffice
**Steps:** On a phone, open Home.

**Expected:** The cards two by two, without their explanations; Needs doing starts within the first screen and a half; the chart and Latest bookings fit the width (Guest hidden on small phones); nothing runs off the right edge.

### G9. A host's Home has no margin · 3 min · backoffice
**Steps:** As the owner, look at Home's four cards. Then open `/api/admin/platform/home?from=2026-01-01&to=2026-12-31` in the same browser.

**Expected:** The cards are the four in G1: no margin, no payouts due, no other host's bookings. The address answers "Admin access required" and no figures (#524, D188).

### G10. A host's Home is as before · 2 min · backoffice
**Steps:** As the owner, repeat G1 and G7.

**Expected:** The same cards and the same Latest bookings as before 82Brands' Home was added: this host only, with the guest's name.

## H. Stops when quoting (#376)

As the owner, on the guest site book a Team day-out 30 days from today for 14 people (name "Hana Test", email hana.test@example.com). Call it **H0**. Open it in **Bookings**.

### H1. Add a stop · 4 min · backoffice
**Steps:** In Build the quote tap **Add a stop**, pick a published stop of yours, tap **Add**.

**Expected:** It joins the list marked **New** with "catalogue GH₵… a person" beside it and an empty price. Price every stop and **Save the quote**. Expected: Quote saved; Stops lists the new stop, Quoted, at your price; History shows **Stop added** by you with the stop's name. No reason was asked for the new stop.

### H2. Take a stop off · 3 min · backoffice
**Steps:** On H0 (now a quote) tap the bin beside one stop.

**Expected:** It is crossed out, "Comes off when saved", and the total underneath drops by its price. **Save changes**. Expected: the stop is gone from Stops; History shows **Stop taken off**; the total is the sum of the stops left.

### H3. Change your mind · 2 min · backoffice
**Steps:** Tap a bin, then the arrow that replaces it; add a stop, then its ×.

**Expected:** Everything is back as it was, and nothing was saved (reload to check).

### H4. One stop stays · 1 min · backoffice
**Steps:** Take off every stop and save.

**Expected:** "Keep at least one stop" and nothing saved.

### H5. A later day · 3 min · backoffice
**Steps:** Book a Romantic weekend (2 nights) on the guest site with more than 10 guests so it asks for a quote. Add a stop and pick **Day 2**.

**Expected:** The stop shows "day 2"; after saving its date in Stops is the arrival date plus one day.

### H6. A quote already sent · 4 min · backoffice
**Steps:** On a quote, add a stop and change another stop's price.

**Expected:** The changed price asks "Why …?"; the new stop doesn't. Save with a reason. Expected: Quote changed, Stop added and Price changed in History.

### H7. The guest's link · 2 min · backoffice
**Steps:** Tap **Copy their link** and open it in a private window.

**Expected:** The guest's page shows the stops as saved, without the one taken off, and the new total.

### H8. A member · 1 min · backoffice
**Steps:** Sign in as the member and open H0.

**Expected:** No Build the quote, no Add a stop, no bins.

## I. Changing the date (#377)

As the owner, book on the guest site: Anniversary or birthday, 20 days from today, 2 people, one stop you can book at once, and pay the deposit. Call it **I0**.

### I1. Preview, then move · 5 min · backoffice
**Steps:** On I0 tap **Change the date** and pick a day 7 days later.

**Expected:** The dialog shows the total, "Paid, stays paid" with the deposit, what's left with "balance by" a date 7 days later than before, and each stop's old → new date. Nothing changes until you type a reason and tap **Move to …**. Then: the page shows the new date on the booking and its stop, History shows **Date changed** by you with from, to and your reason.

### I2. A dearer day · 4 min · backoffice
**Steps:** Ask Build and Operations or Josh to raise the stop's catalogue price, then move I0 again.

**Expected:** The total is up, "up GH₵… from GH₵…"; Left to pay grows by the same; paid is unchanged. Pay the balance from the guest's link: it asks for the new left-to-pay amount.

### I3. Keep today's price · 3 min · backoffice
**Steps:** Move I0 again with **Keep today's price** ticked.

**Expected:** The total stays as it was.

### I4. Cheaper than paid · 3 min · backoffice
**Steps:** On a booking paid in full whose stop got cheaper, pick a new day without keeping the price.

**Expected:** "The new day costs less than the guest has paid …" and no Move button; ticking Keep today's price makes it movable.

### I5. A full or closed day · 4 min · backoffice
**Steps:** Pick a day the stop is closed (from the catalogue's exceptions) or full.

**Expected:** A warning names the stop; or, when moving, "No room on the new day for …" and the booking is unchanged (reload).

### I6. A quote · 3 min · backoffice
**Steps:** On a quote, move it earlier than its pay-by date.

**Expected:** "You priced this booking, so its prices stay"; after moving, Pay by is the new trip day and the total is unchanged.

### I7. A request whose day has passed · 3 min · backoffice
**Steps:** Carry on from I6.

**Expected:** The page says "Change the date, or cancel it"; Change the date moves it and the quote builder comes back.

### I8. Partner stops · 3 min · backoffice
**Steps:** On a booked day with a partner's stop, pick a new day.

**Expected:** A tick box "I've agreed the new day with every partner"; Move stays off until it's ticked.

### I9. Being paid or waiting on a partner · 3 min · backoffice
**Steps:** Start a checkout on another booking and don't pay; open it in the back office.

**Expected:** No Change the date button (the same while a partner hasn't answered).

### I10. The guest's page · 2 min · backoffice
**Steps:** Open I0's guest link.

**Expected:** The new date and, if it changed, the new total and balance date.

### I11. A member · 1 min · backoffice
**Steps:** As the member, open I0.

**Expected:** No Change the date.

### I12. A car that now takes fewer people · 8 min · backoffice
**Steps:** In the Catalogue, open a product of your own priced per car with a schedule and at least 2 places a day, note its **Max guests**, and set it to 4. Book it for 4 people, 30 days from today, and pay the deposit. Set **Max guests** to 2. On the booking tap **Change the date** and pick a day 7 days later. Read the box, tick **Keep today's price** and read it again, then untick it, say why and move it. Put **Max guests** back.

**Expected:** The total doubles, and the box says "… now takes 2 cars, not 1 car. The new number is booked and in the total. Agree it with whoever runs it." With the price kept, the total is as before and it says "The price stays, so 1 car stays booked: check that's enough, or cancel and book again." After moving without keeping the price, the stop says 2 cars at the new price.

### I13. Two flats shared by the group · 8 min · backoffice
**Steps:** Signed in as an 82Brands sys-admin, open `/plan/anniversary-or-birthday` and tap **+** until Who is **9**. Tap **Stay the night**, then tap Celebration cake and **Remove**, and Simple decorated set-up and **Remove**. Pick a Tuesday at least 30 days away. Book it and pay. In the back office open the booking, tap **Change the date** and pick the Tuesday after. Say why and move it.

**Expected:** The planner puts 8 in F1, the big flat and 1 in F2, a flat for two: GH₵1,877 and GH₵704. The box has the same total, GH₵2,581, both flats with their new date, and no line saying that one "now takes" more. It moves.

### I14. A partner's stay moved to a weekend · 8 min · sysadmin
**Steps:** In Senchi Retreat's Catalogue open **Cabin for two** (Test lodge: Weekend Cabins) and set its weekend net rate to **GH₵1,000** (saving asks why and for two-step sign-in). Book it for 2 people, 2 nights from a Wednesday at least 30 days away, and pay. Open `/admin/test-weekend-cabins/partner/trips` and note what the partner is paid. In the back office tap **Change the date**, pick the Friday 9 days later, tick that the partners agree, say why and move it. Look at the partner's trips again. Take the weekend rate off.

**Expected:** Booked at GH₵1,878, with GH₵1,600 to the partner. The box says GH₵2,346.00, "up GH₵468.00", and "Cabin for two: the partner is paid GH₵2,000.00, not GH₵1,600.00." After moving, the partner's trip is on the Friday at GH₵2,000 (two nights at GH₵1,000).

### I15. A stay booked before it had a schedule · 8 min · sysadmin
**Steps:** Book **Riverside room with breakfast** (Test lodge: Riverside Rooms), which has no schedule, for 2 people and 1 night 40 days from today, and pay. On the booking record the partner's yes. In the Catalogue give the room a schedule: every day, 14:00, 1 place. Change the booking's date to 7 days later, ticking that the partners agree. Then, signed out, try to book the same room for that night. Take the schedule off.

**Expected:** It moves at GH₵763, and the stop now has a time, 14:00. The room is full for the second guest.

### I16. A departure the new day doesn't run · 6 min · sysadmin
**Steps:** Book **Guided gorge walk** for 2 people on a Saturday about 30 days away, pay, and record the partner's yes. In the Catalogue change its time from 07:30 to **09:00**. Try to move the booking to the Saturday after, ticking that the partners agree. Put 07:30 back.

**Expected:** "Guided gorge walk doesn't run at 07:30 on the new day. Pick another day, or cancel and book again at another time." The booking keeps its day and time.

### I17. A stay whose check-in time changed · 5 min · sysadmin
**Steps:** Book **F3, a flat for two** for 2 people, 2 nights, on days with no other booking about 60 days away, and pay. In the Catalogue change its check-in from 14:00 to **15:00**. Move the booking a week later. Put 14:00 back.

**Expected:** It moves, and the stop now says 15:00.

## J. Sending the quote or the booking again (#378)

Use H0 (a quote) and I0 (booked). On staging, messages aren't live: only the team's addresses and the allowlist get them.

### J1. Email the quote, held · 3 min · backoffice
**Steps:** On H0, tap **Email the quote**.

**Expected:** A dialog naming hana.test@example.com; **Send** shows "Held by the outbox"; History shows **Sent to the guest** with what: quote, by: email, result: held.

### J2. To an address on the allowlist · 4 min · backoffice
**Steps:** Change H0's guest email to your own allowlisted address (ask Site), then send again after 2 minutes.

**Expected:** "Sent to the guest"; the email arrives with the stops, total, what to pay by when, your note and a link that opens the booking.

### J3. Text their booking · 4 min · backoffice
**Steps:** Book a day with only a phone number on the allowlist (no email) and pay the deposit.

**Expected:** The button reads **Text their booking**; sent, an SMS arrives with the code, the amount left and the link.

### J4. Twice · 2 min · backoffice
**Steps:** Send the same thing again straight away.

**Expected:** "That was sent less than 2 minutes ago …" and only one line in History.

### J5. After changing the date · 4 min · backoffice
**Steps:** On I0 tap **Email their booking**.

**Expected:** The email has the new date and what's left by the new balance date.

### J6. Nothing to send · 2 min · backoffice
**Steps:** On a request (not yet quoted) and on a cancelled booking.

**Expected:** No Email or Text button.

### J7. A member · 1 min · backoffice
**Steps:** As the member, open H0.

**Expected:** No Email button.

## K. Notes (#379)

### K1. Add a note · 3 min · backoffice
**Steps:** As the owner on H0, type "Organiser wants a vegetarian lunch for six" in **Add a note** and tap **Add note**.

**Expected:** History shows **Note** by you with the words. Sign in as the member and add another. Expected: it shows with the member's name.

### K2. Card and ID numbers · 2 min · backoffice
**Steps:** Type "Card 4111 1111 1111 1111", then "Call 024 555 1234 4111 1111 1111 1111", then "Ghana Card GHA-123456789-0".

**Expected:** Each time the help turns red ("Notes can't hold …") and Add note is off. A phone number alone is fine.

### K3. Order · 2 min · backoffice
**Steps:** Carry on from K2.

**Expected:** Notes sit among the other History lines by time.

### K4. Never the guest's · 3 min · backoffice
**Steps:** Open H0's guest link, and the email from J1/J2 if you have it.

**Expected:** No note text anywhere.

### K5. Forgetting · 5 min · sysadmin
**Steps:** (sys-admin). After a booked guest's trip has passed, add a note naming them, then System → Guests and data → forget them.

**Expected:** The note now reads "Cleared when the guest asked to be forgotten." with its author and time kept; Add note is refused on that booking.

## L. Bookings from AI assistants (#431)

Needs at least one booking an assistant sent or made in Home's dates (ask Site to tag one if none).

### L1. Made by assistants · 3 min · backoffice
**Steps:** On Home's **From AI assistants** card tap the big number under Made by assistants.

**Expected:** Bookings opens with "Made by assistants · made \<Home's first day> to \<last day>" above the list, All dates picked, and the same number of bookings as the card; each row says "made by" and the assistant's name.

### L2. Sent, and one assistant · 3 min · backoffice
**Steps:** Back on Home, tap Sent by assistants' number, then an assistant's name under it.

**Expected:** "Sent by assistants" lists only bookings marked "sent by"; the name narrows it to that assistant and its count matches the card's line.

### L3. Other dates · 3 min · backoffice
**Steps:** Change Home's dates and repeat L1.

**Expected:** The list and the card still agree.

### L4. Show all · 1 min · backoffice
**Steps:** Tap **Show all bookings**.

**Expected:** The filter goes and the usual list is back.

### L5. A member · 2 min · backoffice
**Steps:** As the member, repeat L1.

**Expected:** The same list.

## M. 82Brands' Home (#524)

As Josh, a sys-admin, in the 82Brands organisation (Home, with the organisation switcher on 82Brands). Needs the bookings G2 made on the test host and at least one booking with a partner stop that has a net rate (a partner's day trip). Hosts never see these figures: G9 checks that.

### M1. The cards · 3 min · sysadmin
**Steps:** Open Home in 82Brands. Note the five cards.

**Expected:** The date picker (last 14 days) and Daily are the same as a host's Home. Five cards: Bookings, Money collected, Our margin, Payouts due and Money needs attention, all in GH₵ except Bookings. Bookings and Money collected count every host together: they are at least what Senchi Retreat's own Home shows for the same dates. Our margin is GH₵0 if no booking in these dates has a partner stop with a net rate. No guest names anywhere.

### M2. A partner booking moves the cards · 12 min · sysadmin
**Steps:** On the guest site, book one stop from a partner (not Senchi's own) for 2 people, 10 days from today, and pay the deposit only. Reload Home.

**Expected:** Bookings is one more; Money collected is up by exactly the deposit; Our margin is up by the stop's price less the partner's net rate for each of the 2 people (the net rate is on the product in Catalogue), whole, not only for the deposit (less the amount off if you used an offer code); Payouts due is unchanged until the trip is done and the Monday list is built.

### M3. Margin leaves with a refund · 15 min · sysadmin
**Steps:** Cancel the M2 booking with a full refund (Bookings → the booking → Cancel). Reload Home.

**Expected:** Our margin goes back to where it was before M2. Money collected still shows the deposit (refunds are not taken off).

### M4. Payouts due · 5 min · sysadmin
**Steps:** On Payouts in Senchi Retreat, press **Build the list now**, then reload 82Brands' Home.

**Expected:** Payouts due shows the same amount as the unpaid payouts (owed, sending, waiting for the code or failed) on Senchi's Payouts page, and says how many payouts. Marking one paid there lowers it by that payout's amount.

### M5. Money needs attention · 3 min · sysadmin
**Steps:** Compare the red number with System → Payments.

**Expected:** The number of open items is the same; tapping the card opens System → Payments.

### M6. The chart · 3 min · sysadmin
**Steps:** Look at the chart, then hover a point. Pick a range of over a month and choose Weekly.

**Expected:** Two lines, money collected (blue) and our margin (green); their totals above the chart equal the Money collected and Our margin cards. A hovered point names its day (or "week of a Monday") and both amounts in GH₵.

### M7. Latest bookings, all hosts · 3 min · sysadmin
**Steps:** Look at the table under the chart. Tap a code, then go back and tap a host's name.

**Expected:** The newest ten bookings made in these dates, from every host: code, host, day, status and amount, with no guest name, phone or email. A code opens that booking under its host; a host's name opens that host's Home.

### M8. The links · 2 min · sysadmin
**Steps:** Tap Organisations, Payments and Test Lab under the cards, then a host name next to "Host Homes".

**Expected:** Each opens the System page of that name in 82Brands; a host name opens that host's Home.

### M9. A host's own Home is untouched · 2 min · sysadmin
**Steps:** Open Senchi Retreat's Home from the organisation switcher.

**Expected:** The host's four cards, chart and Latest bookings with the guest's name, as in G1 to G7: no margin and no other host's bookings.

### M10. Phone size · 3 min · sysadmin
**Steps:** On a phone, open 82Brands' Home.

**Expected:** The cards two by two, without their explanations; the chart and the table fit the width (Day hidden on small phones); nothing runs off the right edge. Pick a short range (the last 7 days) so the changes are large: a change such as "+625%" stays inside its own card, on the line under the amount when there isn't room beside it, and an amount of ten thousand cedis or more is a little smaller. The same on a laptop with the window made narrow.

### M11. What hosts are charged is in Our margin · 6 min · sysadmin
**Steps:** On a day when no host is charged anything, note Our margin's words. Then use a test host with a commission or a subscription set in System → Hosts' payouts (payouts plan, the sections on what 82Brands charges), once a payout has taken it. Pick last month, from its 1st to its last day, and compare with that host's Reports for the month.

**Expected:** Before: "Guest price less partner net and offer codes, before Paystack fees", and nothing about hosts. After: the same with "; GH₵… commission and GH₵… subscription charged to hosts included" (only the one that is above 0), and those amounts are Reports' **Commission** and **Subscription** for every host together. With the last day left out, the subscription isn't counted.

## N. Booking rules: partner answer windows (#658, D271)

Worked out with `scripts/partner-answer-rules-check.mjs` on the production build, 20 Dec 2026. Needs two-step sign-in on. Put the platform's window back at the end (N6) and press **Use the platform's** on Senchi if you saved its own: other sections expect 4 hours between 07:00 and 20:00.

### N1. A host's Booking rules follow the platform's · 3 min · backoffice
**Steps:**
1. In Senchi Retreat, open **Settings → Booking rules**.

**Expected:** a **Partner answers** card marked **The platform's**: "You follow the platform's until your owner saves your own." Four fields with "Platform's …" under each: **Partners answer from** 07:00 (05:00 to 12:00), **…until** 20:00 (16:00 to 23:00), **Time to answer an ask made in the day** 4 hours (1 hour to 12 hours), **Otherwise, answered by this hour the next morning** 10:00 (07:00 to 14:00). Unless you are Senchi's owner or a sys-admin, the fields are greyed out, there is no **Review and save**, and it says "Only the owner can change them." A partner-only organisation (Dodi World) has no **Booking rules** tab.

### N2. The platform's window, and the terms · 4 min · sysadmin
**Steps:**
1. In the platform organisation open **System → Bookings**; in **Partner answers** set **Time to answer** to 3 and save with a reason; wait 15 seconds.
2. Open `<staging>/terms` and Senchi's **Settings → Booking rules**.

**Expected:** 1: saved, in its history. 2: the terms say "The partner answers by the time your booking page shows: usually within 3 hours between 7am and 8pm, otherwise by 10am the next day." Senchi's card still says **The platform's**, with 3 hours.

### N3. The owner sets Senchi's own · 4 min · sysadmin
**Steps:**
1. In Senchi's **Settings → Booking rules** set **Partners answer from** 05:00, **…until** 23:00, **Time to answer** 1, **next morning** 07:00; **Review and save** with a reason.
2. Set **Partners answer from** 11:00 and **Otherwise … next morning** 10:00, and save.

**Expected:** 1: "Partner answers saved"; the card says **Your own**, and each field shows the platform's under it (07:00, 20:00, 3 hours, 10:00). The terms don't change. 2: "Not saved": "The next morning's answer must come after partners start answering."

### N4. An ask gets Senchi's window; an earlier one keeps its own · 6 min · sysadmin
**Steps:**
1. Before N3, book and pay a day with an on-request stop (A1's card 6, a stop marked on request) and note its **answer by** time on the booking (the partner's Home, or Today).
2. After N3, book and pay another the same way.

**Expected:** 1 keeps its time (the platform's window). 2's answer-by is an hour after you paid when that is before 23:00 (else 07:00 the next morning). The guest's booking page, while the partner is confirming, says "By <that day and time>. If they can't take you, you get every pesewa back."

### N5. Use the platform's · 2 min · sysadmin
**Steps:** In Senchi's **Settings → Booking rules** tap **Use the platform's**, write a reason and confirm.

**Expected:** the card says **The platform's** again with 3 hours; the history shows the change back with your reason. System → Activity has **rules.host_settings_cleared**.

### N6. Put the platform's back · 2 min · sysadmin
**Steps:** In **System → Bookings → Partner answers** set **Time to answer** back to 4 and save with "Back to defaults".

**Expected:** the terms say "usually within 4 hours between 7am and 8pm, otherwise by 10am the next day" again, and their version is the one before N2.

### N7. One partner's own time to answer · 4 min · sysadmin
**Steps:**
1. In Senchi Retreat as its owner, with two-step sign-in on, open **Catalogue → Partners → Dodi World** and find **Time to answer**.
2. Switch on **This partner has its own time to answer**, set 8, write a reason and press **Save time to answer**. Reload.
3. As one of Senchi's admins (not the owner), open the same page.

**Expected:** 1: the switch is off, with "Off: your booking rules' 4 hours." and "Counted between 07:00 and 20:00. An ask made at night, or whose time would run past 20:00, is answered by 10:00 the next morning." 2: "Time to answer saved"; after the reload the switch is on with 8, and **History (1)** shows "the host's window → 8 hours" with your name and reason. The box takes 1 to 12. 3: the switch and the hours are greyed out, with "Only the owner can change it."

### N8. Its asks get its time; the host's own don't · 6 min · sysadmin
**Steps:**
1. In Catalogue, make sure one published Dodi World experience and one of Senchi's own are **On request** (note what each was). After N7, between 07:00 and 12:00, book and pay a day with an on-request stop of Dodi World's and one of Senchi's own.
2. Look at both stops' **answer by** times on the booking.
3. On Dodi World's page switch **its own time to answer** off, with a reason, and save. Look at the booking again, then book and pay the same day once more. Put both products back as they were.

**Expected:** 2: Dodi World's is 8 hours after you paid; Senchi's own is 4 hours after. (Paid after 12:00, Dodi World's is 10:00 the next morning.) The guest's booking page names both stops, each with its own time. 3: the first booking's times don't move; on the new one both are 4 hours after you paid (paid after 16:00: both 10:00 the next morning).




## O. Each host's own group size and Today (#674, D295)

Worked out with `scripts/host-booking-rules-check.mjs` on the production build, 24 Dec 2026. Needs two-step sign-in on. As Senchi's owner (or a sys-admin); the planner signed in as a sys-admin while booking is closed to guests. Press **Use the platform's** at the end (O6): other sections expect 10 people, 24 hours and 7 days. **Pick a day** whose stops all have prices, 5 people within its group size.

### O1. The card follows the platform's · 2 min · backoffice
**Steps:** In Senchi Retreat open **Settings → Booking rules**.

**Expected:** **Group size and Today** comes first, marked **The platform's**: **Groups larger than this ask for a quote** 10 (2 to 100), **A quote request shows as late after** 24 hours (1 hour to 168 hours), **Balances show on Today this long before they fall due** 7 days (1 day to 30 days), and who pays when a group's booking in shares moves to a dearer day: **The organiser who booked**. Only the owner or a sys-admin can change them. System → Bookings has the same card, second on the page.

### O2. Senchi's own · 3 min · sysadmin
**Steps:** Set 4 people, 2 hours and 20 days, tap **Review and save**, read the line under the title and save with "Testing O2".

**Expected:** The review lists the three changes and says "New bookings follow the group size; a booking or request already made stays as it is. Today follows its two windows at once. A change of date follows the rule of the day it is made." (never "current.applies"). After saving, the card says **Your own**, with the platform's numbers under each field.

### O3. A group above it asks, and the Book screen says why · 5 min · sysadmin
**Steps:** Wait 15 seconds. In the planner open your day for **5** people and tap the button at the bottom. Close it, make it **4** and open it again.

**Expected:** For 5: the button is **Ask to book**; the sheet says "Groups over 4 are priced by your host first, so this is a request: nothing is held or paid until you agree. At the usual prices it comes to GH₵…", the button is **Send my request**, and there is no offer-code link and no "I hold your places". For 4: **Book**, then **Hold my places and pay GH₵…**.

### O4. The request · 4 min · sysadmin
**Steps:** Send the request for 5.

**Expected:** The booking page says it's with the host; nothing is held and nothing is asked for. It's in Home's **Quote requests**.

### O5. Today's windows · 5 min · sysadmin
**Steps:** Leave O4's request for two hours, then open Home. Look at a booked trip whose balance falls due in 8 to 20 days.

**Expected:** The request is red two hours after it was sent, and the attention addresses get one email about it. The balance is in **Balances coming due**, not red.

### O6. Back to the platform's · 3 min · sysadmin
**Steps:** Tap **Use the platform's**, give a reason, confirm, and wait 15 seconds. Open Home and the planner for 5 people again.

**Expected:** The dialog says the same line as O2's review. The card says **The platform's**. The request is no longer red (until 24 hours) but still a request; the balance is gone from Home until 7 days before; 5 people can **Book**.

## P. Light or dark (#143, D303)

As the owner of the test host, on a laptop unless a test says otherwise.

### P1. Light until you choose · 3 min · backoffice
**Steps:** Set the laptop to dark mode. Sign in and open Bookings.

**Expected:** The back office is light: white cards on an off-white page.

### P2. Choose Dark · 3 min · backoffice
**Steps:** Menu under your name → **Appearance** → **Dark**. Open Home, Bookings, one booking, Catalogue, Payouts and Settings.

**Expected:** Each page turns dark at once: near-black page, cards the same or slightly lighter with a thin border, light text, light orange main buttons with dark writing. Every badge, alert and field can be read.

### P3. It is remembered · 2 min · backoffice
**Steps:** Reload the page. Sign out, sign in again and open Bookings.

**Expected:** Dark both times, with no light flash on reload. The sign-in page itself is light.

### P4. The public site stays light · 2 min · backoffice
**Steps:** With Dark chosen, open the site's home page and an occasion in the same browser.

**Expected:** Both are light, as before.

### P5. Phone size · 3 min · backoffice
**Steps:** On a phone, sign in, choose **Dark** and open the menu and a booking.

**Expected:** Dark, readable, nothing hidden.

### P6. Back to Light · 1 min · backoffice
**Steps:** Menu under your name → **Appearance** → **Light**.

**Expected:** The back office is light again at once.

### P7. A partner's pages · 3 min · backoffice
**Steps:** Sign in as the owner of a partner organisation (not also a host). Menu under your name → **Appearance** → **Dark**. Open their pages: Home, Trips and Your money.

**Expected:** Dark, with teal main buttons and every badge readable.

### P8. Theme previews stay light · 4 min · sysadmin
**Steps:** (sys-admin). Choose **Dark**, then open System → Themes and then one theme's editor.

**Expected:** The page around is dark. Each theme's whole card stays in the guest's light colours, and its badges can be read.

## Q. Partner types for add-ons (#94)

### Q1. Add a partner of each new type · 5 min · sysadmin
**Steps:** (Once per database: if a name is taken, add a number.) Catalogue → **Partners** → **+ Partner**. Add "Test Lens" with **Type** Photographer, then "Test Print" (Branded banner), "Test Trays" (Food trays) and "Test Wash" (Laundry).
**Expected:** **Type** lists, in order: Boat cruises, Restaurant, Resort, Lodge, Driver / transport, Private cook, Photographer, Branded banner, Food trays, Laundry, Other. Each partner opens on its own page with that type, and the Partners tab shows it under the name (Photographer, Branded banner, Food trays, Laundry).

### Q2. Change a partner's type · 3 min · backoffice
**Steps:** Open a partner, note its **Type**, choose **Food trays** and **Save**. Reload. Then put the type back and **Save**.
**Expected:** after the reload it says Food trays, on the page and on the Partners tab; after putting it back, the old type.

### Q3. A new partner with nothing published stays hidden · 4 min · sysadmin
**Steps:** After O1. Signed out, open /partners/test-lens and /experiences, then go through Romantic weekend's plan.
**Expected:** /partners/test-lens is a 404, Test Lens is listed nowhere, and the plan offers no photographer.

### Q4. Occasions promise no add-on that isn't sold yet · 3 min · guest
**Steps:** Open Romantic weekend and read **Can we add something special?**. Open Team day out and read **Can we add our logo?**.
**Expected:** the first offers a cake or a simple room set-up, the second your company logo on the quote page. Neither mentions a photographer or a banner.

## R. Your business's logo (#751)

Use a PNG or JPG under 1 MB as the logo. Put the old logo back at the end if there was one.

### R1. Choose a logo · 3 min · backoffice
**Steps:** As the owner, open **Settings → Organizations**, tap **Choose** under **Logo** and pick the picture. Don't tap **Save changes**. Then reload the page.

**Expected:** "Logo saved". The new logo shows in the Logo row and the side menu (on a phone, open the menu) at once, and is still there after the reload.

### R2. A file that won't do · 3 min · backoffice
**Steps:** 1. Choose a picture over 1 MB. 2. Rename a text file to end in .png and choose it.

**Expected:** 1: "That logo is over 1 MB. Choose a smaller one." 2: "Choose a JPG, PNG, GIF or WebP picture". The logo from R1 stays both times.

### R3. The invitation shows it · 4 min · backoffice
**Steps:** As the owner, **Settings → Members**, invite an address you can read. Open the invitation's link in a private window, without signing in.

**Expected:** the logo from R1 shows on the invitation, above the business's name.

### R4. A member can't change it · 3 min · backoffice
**Steps:** Signed in as the Member (set-up step 1), open **Settings → Organizations**, choose a picture, then reload.

**Expected:** an error message; after the reload the logo from R1 is still there.

## S. The platform's name (#870)

### S1. Tabs, and sign-in · 3 min · backoffice
**Steps:** Sign out, open the sign-in page, then sign in and open Bookings.

**Expected:** Sign-in welcomes you to Show Up And Go. The tab in the back office ends "· Show Up And Go". Your business's own name is unchanged in the menu.

### S2. Two-step sign-in's new entry · 5 min · backoffice
**Steps:** On a test login without two-step sign-in, turn it on and scan the code. Sign out and in again.

**Expected:** The authenticator app lists the account as **ShowUpGo**, and the sign-in page asks for "the 6-digit code for ShowUpGo". An entry made before this keeps its old label and still works.

### S3. A rename · 10 min · sysadmin
**Steps:** On staging's Railway set `NUXT_PUBLIC_BRAND_NAME` to `Harbour Days Out`, delete `NUXT_PUBLIC_BRAND_SHORT`, then redeploy the latest commit so the site is built again (the manifest is made at build time). Open the home page, `/manifest.webmanifest` and `/api/health`. Put both values back.

**Expected:** The header and tabs say Harbour Days Out. In the manifest `name` is "Harbour Days Out" and `short_name` "Harbour Days" (12 characters at most). Health says `"brand":"set"`. Nothing else needed changing.

### S4. The old setting · 5 min · sysadmin
**Steps:** On staging delete `NUXT_PUBLIC_BRAND_NAME` and set `NUXT_APP_NAME` to `Old Name`. After the redeploy look at `/api/health` and Railway's log. Put the settings back and delete `NUXT_APP_NAME`.

**Expected:** Health says `"brand":"retired"`, the header says Old Name, and the log has one line: "[brand] NUXT_PUBLIC_APP_NAME and NUXT_APP_NAME are retired: set NUXT_PUBLIC_BRAND_NAME instead."

## T. The email you sign in with (#711)

Use a test account that isn't in `NUXT_SUPER_ADMIN_EMAILS`, with a password, and a second address you can read. On staging, 82Brands first adds both addresses to `NUXT_MESSAGES_ALLOWLIST`, or the emails are held. **Send the link** works five times from one place, wrong passwords included, then not until an hour has passed with no try: T1 uses two and T5 up to three, so do T6 an hour later or from another connection. Expected results were worked out by running the code (`scripts/change-email-check.mjs` on the production build, 26 Dec 2026).

### T1. Ask for it · 4 min · backoffice
**Steps:** In **Settings → Profile**, under **Change your email**, type the second address and a wrong password, and tap **Send the link**. Then type the right password and tap it again.

**Expected:** First: "Not sent: That isn't your password." and no email. Then "Look in that inbox" names the address, and one email comes to it: "Confirm your new email". The **Email** field still shows the old address.

### T2. Open it signed out, and say no · 4 min · backoffice
**Steps:** Open T1's link in a private window. Sign in there with your old email. Tap **Not now**.

**Expected:** The sign-in page, then Settings → Profile asking "Sign in with (the new address) from now on, instead of (the old one)?". After **Not now** the form is back and the **Email** field still shows the old address.

### T3. Open it, and say yes · 4 min · backoffice
**Steps:** Open the same link in the browser where you're signed in and tap **Use this email**. Then look in the old address's inbox. Sign out, try the old email, then the new one.

**Expected:** Opening it changes nothing by itself. After the tap: "Email changed: You sign in with (the new address) from now on." The old address gets one email, "Your sign-in email was changed", which doesn't name the new one. The old email no longer signs in; the new one does, with the same password.

### T4. The link again · 2 min · backoffice
**Steps:** Open T1's link once more, signed in, and tap **Use this email**.

**Expected:** "Not changed: That link doesn't work any more. It may have been used already: your sign-in email is the one shown above." Nothing changes and no email comes.

### T5. An address somebody uses · 3 min · backoffice
**Steps:** Ask to change to a colleague's sign-in address, with your password. Then change your own email back, as in T1 and T3.

**Expected:** The same "Look in that inbox" as in T1, but neither of you gets an email and nothing changes. Changing back works as before.

### T6. A server administrator · 2 min · sysadmin
**Steps:** Signed in as Josh, ask to change the email, with the right password.

**Expected:** "Not sent: Your email is one the server knows its administrators by. In Railway, take it out of NUXT_SUPER_ADMIN_EMAILS; change it here; then add the new one there."

## U. Percents agreed with partners (#1084)

As a sys-admin in **System → Bookings**, then as Senchi Retreat's owner in Catalogue.

### U1. The card and its bounds · 4 min · sysadmin
**Steps:**
1. Open **System → Bookings** and find **Percents agreed with partners**.
2. Set **A partner's commission, … up to** to 15 and **Our markup on a partner's net rate, from** to 20, and save with a reason.
3. Set **A new product's markup starts at** to 25 as well, and save.

**Expected:** 1: a commission from 0% up to 100%, a markup from 0% up to 300%, a new product's at 15%, and a partner keeps at most 100%. 2: "A new product's markup must be between the least and the most.", and nothing is saved. 3: saved, and History shows the three changes

### U2. On a partner and a product · 5 min · backoffice
**Steps:**
1. With U1's bounds set, wait 15 seconds. In Catalogue open a partner paid by commission and read the line under **Commission (%)**. Type 40 and leave the box. Then type 12.5 and save.
2. Open a product whose markup is 15% and read the line under **Markup (%)**. Change only its description and save.
3. Add a new product and open it.

**Expected:** 1: "Whole percents, 0 to 15"; 40 becomes 15, or what was agreed when that is more. 12.5 stays as typed, and saving says "A commission is a whole percent, so 12.5% can't be kept. Use 12% or 13%." 2: "Whole percents, 20 to 300"; the markup is still 15 and it saves. 3: its markup is 25

### U3. Put it back · 1 min · sysadmin
**Steps:** Set the card back to its defaults and save.

**Expected:** Saved; the lines under the boxes say 0 to 100 and 0 to 300 again
