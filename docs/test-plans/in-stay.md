# Senchi test plan: in-stay ordering

Tests for ordering from the QR card in a flat, and the host app with and without signal (#66, D309 to D312), guests changing their own orders and gift cards (#724, D337, D338), and stays on a company's credit (#723, D336), and a stay whose dates change (#793, D366). Run them on staging: guest tests on a phone, host tests on a second phone, set-up on a laptop. Expected results were worked out by running the code (`scripts/in-stay-check.mjs`, `scripts/in-stay-flow-check.mjs` and the production build, 24 Dec 2026). The menu, its prices and times are the test ones in `seeds/test-stays.json`: estimates, not agreed prices.

## 0. Test data

One stay in flat F2 that starts today, paid in full, and two people on the host's team.

### 0. Cards and menu · 5 min · backoffice
**Steps:**
1. As the host's owner, open **In-stay ordering**. Check F2 and F3 are on; if not, **Turn on** each.
2. Check **Breakfast**, **Chef dinner in your flat**, **Celebration set-up** and **Car back to Accra** say **Only on the menu**.
3. **Print card** for F2 and print it, or leave it open on the laptop to scan.

### 01. A stay today · 10 min · backoffice
**Steps:**
1. On the guest site book flat F2 for 2 people and 2 nights, starting tomorrow, with your own phone number. Pay it in full on Paystack's test page. Keep the booking link and code.
2. As the owner: Bookings → the booking → **Move**, choose today, keep today's prices, confirm.

### 02. Two people on the team · 5 min · backoffice
**Steps:**
1. Give the test host an owner with two-step sign-in on, and a member (Settings → Members).

## A. Opening the menu

### A1. Scan and type the code · 3 min · guest
**Steps:**
1. On a phone that didn't make the booking, scan F2's card.
2. Type the booking code in small letters and the last four digits of the phone that booked. **Open the menu**.

**Expected:** before opening, "What would you like?" with two boxes. After, "What would you like, `<first name>`?" and "F2 · until `<day they leave>`". No surname, phone number or price of the stay anywhere.

### A2. The phone that booked · 2 min · guest
**Steps:**
1. On the phone that booked, open the booking link and tap **See the menu** under **In your flat**.

**Expected:** the menu opens with nothing to type.

### A3. Wrong details · 3 min · guest
**Steps:**
1. In a private window, scan the card and try the right code with wrong digits, then a code that doesn't exist.
2. Scan F3's card and use the right code and digits.

**Expected:** each time the same message: "I can't match that to someone staying in `<flat>` now. Check the code and the four digits."

### A4. Not staying today · 3 min · guest
**Steps:**
1. Scan the card with the code and digits of a booking for F2 on another date.

**Expected:** the same message as A3.

## B. Ordering and paying

### B1. The menu by when · 2 min · guest
**Steps:**
1. Read the menu from A1.

**Expected:** groups in this order, each only if it has something: Evenings (Celebration set-up GH₵1,200, Chef dinner GH₵250 a person), Mornings (Breakfast GH₵150 a person), Out and about (Ride back to Accra, from GH₵1,200, for up to 30 in one). Each says when it's next offered and how far ahead to order. Something too late or full for the whole stay says so and has no plus.

### B2. Order for two · 5 min · guest
**Steps:**
1. Tap plus on **Breakfast**. Tap its plus again for a second person, then **See my order**.
2. Choose 08:30, write "No fish, please", and tap **Pay GH₵300**.
3. Pay with Paystack's test card.

**Expected:** the bar says Breakfast for 1 and GH₵150, then Breakfast for 2 and GH₵300. After paying you come back to the menu. Within a few seconds: "Paid. I'm letting your host know", with Paid, Seen, On its way, Done and only Paid filled. Nothing is still picked.

### B3. Leave without paying · 4 min · guest
**Steps:**
1. Order the **Ride back to Accra** for 1 person, in the car, and tap **Pay GH₵1,200**. On Paystack's page go back.

**Expected:** "Not paid yet: GH₵1,200", with how long I'm keeping it (15 minutes from the order by default) and **Pay GH₵1,200**. After that time: "The time to pay ran out, so that order was let go. Order it again below."

### B4. No signal while paying · 3 min · guest
**Steps:**
1. Pick something, open the order, turn on flight mode and tap **Pay**.
2. Turn flight mode off and reload the page.

**Expected:** it says nothing was ordered or paid. After the reload your choices are still there and no code is asked for.

### B5. On the booking · 2 min · guest
**Steps:**
1. Open the booking link.

**Expected:** **In your flat** lists Breakfast for 2 with its day, time, price and step. The total has gone up by GH₵300. The day's stops don't include breakfast.

### B6. Two mornings at once · 3 min · guest
**Steps:**
1. Add **Breakfast** for 2, open the order, and under **Which days** tap a second day.

**Expected:** "Breakfast for 2, 2 days" and GH₵600, with one time for both days, and one payment.

### B7. A time that fills · 5 min · guest
**Steps:**
1. On two phones open the menu for F2 and F3 (or F2 twice). On both add **Chef dinner** for 2 at the same time today.
2. Pay on both, then try the same time again on either.

**Expected:** 4 places a time: the third order is refused, says so, and asks you to choose a time. It never moves you to another time by itself.

### B8. A ride for five · 6 min · guest
**Steps:**
1. Tap plus on **Ride back to Accra**, then its plus four more times. (If the menu has only **Car back to Accra**, the test site's products were last set up before 27 Dec 2026: stop and tell Josh.)
2. Tap **2 cars**, then plus once more.
3. Tap plus until it is for 9.
4. Add **Celebration set-up**.
5. Take everything but the ride off, tap minus until it is for 5, tap **2 cars** and pay GH₵2,400. Look at the host app, or Home.

**Expected:** 1: it starts at "1 person" with the car picked (GH₵1,200), whatever the booking says. At "5 people": "2 cars, up to 3 in each" GH₵2,400, "Big car, takes 6" GH₵1,600 (picked, the lowest), "Minibus, takes 14" GH₵2,800, "Bus, takes 30" GH₵5,500. 2: for 6, the 2 cars stay picked. 3: at 9 the cars say "Not enough free for 9" (there are 2), so the minibus is picked: GH₵2,800, less than two big cars at GH₵3,200. 4: the set-up has no number of people to choose. 5: the host reads "Car back to Accra for 5 people (2 cars)".

### B9. A vehicle of your own · 6 min · backoffice
**Steps:**
1. In Catalogue, open **Minibus back to Accra**. Set **Ride guests choose it for** to "Airport run" and save. Reload the flat's menu.
2. Empty **Max guests** and save.
3. Set it back to 14, and the ride to "Ride back to Accra", and save.

**Expected:** 1: the menu has **Minibus back to Accra** on a line of its own, "GH₵2,800 a minibus, for up to 14", and the ride no longer offers a minibus. 2: not saved: "Say how many people the vehicle takes (Max guests), so guests can choose it". 3: the minibus is back among the ride's vehicles.

## C. What the guest sees next

### C1. Each tap · 4 min · guest
**Steps:**
1. Keep the menu open. Ask the host to tap **I've seen it** on breakfast.

**Expected:** within half a minute the page says "`<Host's first name>` has your order" and "From `<name>`'s tap at `<time>`."

### C2. Nobody has seen it · 17 min · guest
**Steps:**
1. Order and pay for something, and ask the host not to touch it for 15 minutes.

**Expected:** at first "Not seen yet. If it's still like this at `<15 minutes after paying>`, ask a person." After that time, "Your host hasn't seen it yet. Ask a person, so it isn't missed." with a WhatsApp button.

### C3. The host can't do it · 3 min · guest
**Steps:**
1. Ask the member (not the owner) to say they can't do an order because the cook isn't free. Look at the menu page.
2. Ask the owner to send the money back. Look again.

**Expected:** first "Not this time, sorry", the reason, and "GH₵… is coming back to you; your host is sending it." Then "… is on its way back to you." It never says refunded before the owner sends it.

## D. The host app with signal

### D1. Open it · 3 min · backoffice
**Steps:**
1. On a phone, sign in as the member and open `/host/<the test host>`. Add it to the home screen.

**Expected:** "Today" with the date and "Up to date". New orders on top with the flat, what, for how many, the first name and the note. No booking code, surname or phone number.

### D2. Take an order through · 3 min · backoffice
**Steps:**
1. On an order for today tap **I've seen it**, **On its way**, **Done**.

**Expected:** it moves from New to Next to Done today. An order for tomorrow offers **I've seen it** but not **On its way**.

### D3. Arrivals · 2 min · backoffice
**Steps:**
1. Tap **They're in** on the stay that starts today.

**Expected:** it moves to Done today as "`<first name>` is in", with the time.

### D4. A notification · 4 min · backoffice
**Steps:**
1. Tap **Tell me about new orders** and allow it (on an iPhone, open the app from the home screen first). Close the app.
2. Order something as the guest.

**Expected:** within about a minute and a half, "New order for F2" with what and when, and no guest's name. Tapping it opens Today. If the button isn't there, push isn't set up on this site: report blocked.

### D5. A group in two flats · 8 min · backoffice
**Steps:**
1. Do this when nobody stays in F1 or F2 tomorrow: once 01's stay is over, or before it is booked. Signed in as an 82Brands sys-admin, open `/plan/anniversary-or-birthday` and tap **+** until Who is **9**. Tap **Stay the night**, take the other stops off, and pick a day at least 30 days away. Book it and pay.
2. In the back office open the booking, tap **Change the date**, pick tomorrow, tick **Keep today's price**, say why and move it.
3. Open the host app.

**Expected:** The planner puts 8 in F1, the big flat and 1 in F2. The host app's **Tomorrow** has F2 with "`<first name>` arrives, 1 person", not 9 people. (F1 has no card on the test site, so it isn't listed.)

## E. The host app with no signal

### E1. Tap with no signal · 4 min · backoffice
**Steps:**
1. Open the host app, wait for "Up to date", then turn on flight mode.
2. Close the app and open it again.
3. Tap **I've seen it** on an order.

**Expected:** Today still shows, with "No signal. This is Today as it was at `<time>`." The order says "Seen `<time>`, waiting to send" and a line says 1 tap is waiting. "I can't do this" says it needs signal and can't be tapped.

### E2. The signal returns · 2 min · backoffice
**Steps:**
1. After E1, turn flight mode off with the app open.

**Expected:** "Up to date", nothing waiting, and the guest's page shows the time you tapped, not the time it was sent.

### E3. With the app closed · 5 min · backoffice
**Steps:**
1. On an Android phone with Chrome: flight mode on, tap an order, close the app, flight mode off. Don't open the app. Look at the guest's page after a few minutes.

**Expected:** the guest sees the tap. On an iPhone it goes when you next open the app instead.

### E4. It changed meanwhile · 5 min · backoffice
**Steps:**
1. On the member's phone turn on flight mode and tap **I've seen it** on a new order.
2. On another phone, as the owner, say you can't do that order.
3. Turn the member's flight mode off.

**Expected:** "While you had no signal": the order had changed, and your "Seen" came too late, so the guest wasn't shown it. **OK** clears it.

### E5. Sign out · 2 min · backoffice
**Steps:**
1. Tap **Sign out** in the host app and confirm. Turn on flight mode and open `/host/<the test host>` again.

**Expected:** the page doesn't open, or opens with nobody's name or order.

### E6. Overnight · 5 min · backoffice
**Steps:**
1. In the evening, with an order for tomorrow morning marked seen, open the host app and turn on flight mode. Open it again after midnight.

**Expected:** the date is the new day, and the morning's order is under Next with **On its way**.

### E7. Someone else signs in · 5 min · backoffice
**Steps:**
1. As the member, tap an order in flight mode. Sign out in the back office on the same phone once there's signal, and sign in as another member. Open the host app.

**Expected:** Today opens as usual. Nothing from the first member is waiting.

## F. Can't do it, and refunds

### F1. A member says no · 4 min · backoffice
**Steps:**
1. As the member tap **I can't do this** on a paid order. Tap **Tell the guest** without a reason, then choose **The cook isn't free** and tap it again.
2. As the owner open Home.

**Expected:** without a reason, "Say why first." With one, the order goes from the member's list. The owner's Home has a red row "Send GH₵… back · F2" with **Send it back**.

### F2. The owner sends it · 3 min · backoffice
**Steps:**
1. As the owner with two-step sign-in, tap **Send it back** and confirm.

**Expected:** "On its way back to the guest", the row goes, and the booking's Money lists a refund of exactly that item's price.

### F3. An owner without two-step sign-in · 3 min · backoffice
**Steps:**
1. Turn the owner's two-step sign-in off and try F2 on another owed order. Turn it on again after.

**Expected:** refused, saying two-step sign-in is needed. Nothing is sent.

### F4. An owner says no · 2 min · backoffice
**Steps:**
1. As the owner with two-step sign-in, say you can't do a paid order.

**Expected:** "GH₵… is on its way back to the guest." Nothing is left to send.

## G. Cards and the menu

### G1. A new code · 4 min · backoffice
**Steps:**
1. Tap **New code** for F2 and confirm. On the guest's phone with the menu open, reload. Scan the old card.

**Expected:** both stop working. The newly printed card works with the code and digits.

### G2. Only on the menu · 4 min · backoffice
**Steps:**
1. Put a published thing that sells without asking first on **Only on the menu**. Look for it on the guest site and open its page's address.
2. Set it back.

**Expected:** it's gone from the site's lists and its page isn't found, and it's on F2's menu. After, it's back on the site.

### G3. Something that can't go on · 2 min · backoffice
**Steps:**
1. Look at things that aren't published, have no price, or ask the partner first.

**Expected:** each says why instead of offering a choice.

### G4. A stay moves with its orders · 8 min · backoffice
**Steps:**
1. Make another stay as in 01, in F3. Open its menu and order **Breakfast** for 2 tomorrow at 08:30 and **Chef dinner in your flat** for 2 tomorrow at 19:00. Pay the GH₵800.
2. In the Catalogue close **Chef dinner in your flat** on the day 8 days from today.
3. On the booking tap **Change the date**, pick the day 7 days from today and tick **Keep today's price**. Read the box.
4. As the owner with two-step sign-in, say why and move it. Open the guest's booking page, and the host app.
5. Open the dinner's day again in the Catalogue.

**Expected:** the box says **Ordered in the flat, moves with the stay:** Breakfast for 2, 08:30, with its old and new date; and **Not offered on the new days, so cancelled and refunded, GH₵500.00:** the dinner. The total is GH₵500 lower and **Left to pay** is as it would be for the stay alone. After moving, the message says the refund is on its way. The guest reads the breakfast on its new day, "Moved. I'm letting your host know", and the dinner "Off, as your stay moved", GH₵500 coming back. The host app has the breakfast under **New**.

### G5. The refund without two-step sign-in · 4 min · backoffice
**Steps:**
1. Do G4 again as an owner without two-step sign-in.

**Expected:** it moves, and the message says the cancelled orders are still to refund. Today has "Send GH₵500 back" in red; the owner with two-step sign-in sends it, once.

### G6. Once something is served · 3 min · backoffice
**Steps:**
1. On a stay with an order, tap it through to **Done** in the host app. Then try to change the stay's date.

**Expected:** refused: "The stay has begun: Breakfast for 2 is done. So its day can't change here. Settle it with the guest."

### G7. The host's own rule · 4 min · backoffice
**Steps:**
1. As the owner with two-step sign-in: Settings → Booking rules → In-stay ordering, set **When you change the dates of a stay that has orders** to **The change is refused**, with a reason.
2. Try to change the date of a stay with an order not yet served. Put the rule back.

**Expected:** refused, naming Settings → Booking rules. A stay with no orders still moves.

### G8. A partner hears that it's off · 8 min · backoffice
**Steps:**
1. In **In-stay ordering** set **Senchi to Kotoka departures** to **On the menu and the site**.
2. On the guest's phone order it for a day that is more than 24 hours away (it needs a day's notice), and pay. Wait two minutes.
3. As an owner or admin, in the host app tap **I can't do this** on it, choose a reason and confirm.
4. Open the booking's page in the back office and read **Activity**. Wait two minutes and reload it. Then set the product back to **Not on the menu**.

**Expected:** after 2, one line **Partner told of an order**. After 3, straight away, one line **Partner told an order is off**, and still one after two minutes. On staging the messages themselves are held, except to people on the allowlist: theirs says "Not needed: …", with the day, and the time if it has one, and "Please don't go."

## H. Changing your mind, and gift cards

Use the stay from 01, with breakfast ordered for tomorrow. Settings → Booking rules → In-stay ordering is at its defaults (guests can change until 2 hours before).

### H1. Move it · 3 min · guest
**Steps:**
1. On the menu, under your breakfast, tap **Move or cancel**.
2. Pick the other time and tap **Move it**.

**Expected:** "Moved. Breakfast for 2 is now tomorrow at …. I'm letting your host know." It shows once, at the new time, and says "Moved. I'm letting your host know". You weren't asked to pay.

### H2. The host sees it as new · 2 min · backoffice
**Steps:** Tap **I've seen it** on the breakfast before H1, then look at the host app after it.

**Expected:** the breakfast is back under **New**, at its new time, with "Moved here at …" and **I've seen it** to tap again.

### H3. Cancel it · 3 min · guest
**Steps:** Tap **Move or cancel**, **Cancel it**, then **Yes, cancel it**.

**Expected:** before you confirm it says all of its price goes back to what you paid with. After: "Cancelled. GH₵… is on its way back to what you paid with." The breakfast says you cancelled it and its money is on its way.

### H4. The host doesn't make it · 2 min · backoffice
**Steps:** Open the host app after H3.

**Expected:** the breakfast is under **Cancelled by guests** with "Please don't make it." There is no red **Send … back**.

### H5. Too late · 4 min · backoffice
**Steps:**
1. In Settings → Booking rules set guests can change **until** 48 hours before, and save.
2. On the guest's phone order dinner for tomorrow and pay.

**Expected:** the new dinner has no **Move or cancel**. An order made before the change still has it.

### H6. It's on its way · 2 min · backoffice
**Steps:** Put the setting back to 2. Order something for later today, tap **On its way** in the host app, and look at the guest's phone.

**Expected:** no **Move or cancel** on it any more.

### H7. Pay with a gift card · 4 min · backoffice
**Steps:** Use a test gift card with GH₵500 on it. Order **Chef dinner in your flat** for 1 (GH₵250), tap **Pay with a gift card**, type the code in small letters and pay.

**Expected:** no Paystack page. "Your gift card paid GH₵…. GH₵… is left on it." The order is on the menu page like any other.

### H8. Not enough on the card · 2 min · backoffice
**Steps:** With the card from H7, order something that costs more than is left on it.

**Expected:** "That card has GH₵… left and this order is GH₵…. A card pays for all of an order, so order less or pay by MoMo or card." Nothing is taken from the card, and **Pay another way** opens Paystack.

### H9. Back onto the card · 2 min · backoffice
**Steps:** Cancel what the card paid for in H7. Open the card's page.

**Expected:** all of it is back on the card at once.

## I. A stay a company pays for

As a sys-admin with two-step sign-in: give a test company credit terms with a limit well above the stay. Book F3 from today for 2 nights, name the company on the booking, issue the invoice and confirm it on credit.

### I1. Order on the bill · 4 min · backoffice
**Steps:** Scan F3's card, open the menu with the booking's code, and order breakfast for 2.

**Expected:** the page says orders go on your company's bill and that they'll see them. The button says "Order it, GH₵… on the bill". There is no Paystack page and no gift card. Then: "Ordered. It's on your company's bill, and I'm letting your host know."

### I2. What the host sees · 2 min · backoffice
**Steps:** Open the host app and the booking in the back office.

**Expected:** the order says **On the company's bill**. The booking's total is higher by the order, still on credit, with no payment on it.

### I3. The limit · 3 min · backoffice
**Steps:** Set orders on a company's bill to GH₵400 in Settings → Booking rules, reload the menu and pick more than is left.

**Expected:** the order page says how much room the bill has, and the button is off until you take something off. Put the setting back to GH₵1,000.

### I4. Off the bill · 2 min · backoffice
**Steps:** Order a second thing, a dinner for tomorrow. Cancel the breakfast from the guest's phone, and refuse the dinner from the host app.

**Expected:** both say it's off the company's bill, on the menu and on the booking page. Nobody is asked to send money back.

### I5. The invoice · 5 min · sysadmin
**Steps:** The day after the stay ends, open the booking's **Company** card.

**Expected:** one new invoice in force, with the stay and each order on it, and the earlier one void: "Replaced: it now lists what was ordered during the stay." It isn't emailed until you send it.
