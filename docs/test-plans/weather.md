# Senchi test plan: weather

Tests for weather-aware plans (#135, D181): forecasts for outdoor stops, the guest's warning, a move asked, and the partner's answer, or staff's for a partner with no login (#536, D229); and weather changes to the next day or an indoor swap, with the difference paid or sent back (#590, D261, sections E to G; worked out with `scripts/weather-change-check.mjs` on the production build, 19 Dec 2026). Run them on staging. Real forecasts can't be ordered, so the test data sets a wind line so low that any forecast crosses it. Report failures by number (A2, C3). Expected results were worked out by running the code (`scripts/partner-portal-check.mjs` with a stand-in forecast, and the production build, 16 Dec 2026), not by hand.

## 0. Test data

### 0. A product to watch, and the switch · 15 min · sysadmin
**Steps:**
1. Read MET Norway's terms (https://docs.api.met.no/doc/TermsOfService) and, if you accept them, set `NUXT_WEATHER_USER_AGENT` on staging's Railway to `SenchiExperiences/1.0 (your email)`, then redeploy.
2. In the back office, Catalogue, open a partner's published product with two or more departures a day (for example the island cruise, 10:00 and 14:00). Under **Where guests meet**, set **The gate's pin** to `6.2546, 0.0839` and tap **Save the gate**; then switch on **Happens outdoors**, set **Warn guests at wind of (km/h)** to `1` and leave rain empty. Save.
3. Give the partner a login (partner logins plan, section 0) so someone can answer on the partner's Home.
4. Book that product for a date 2 or 3 days ahead at its later departure, with your own phone or email on the allowlist, and pay the deposit. If it is sold on request, answer yes as the partner.
5. Wait for the next hour's run (17 minutes past the hour, Ghana time).

### 01. Weather changes: a stay, an indoor stop and four bookings · 25 min · sysadmin
**Steps:** for sections E to G (#590, D261), with the product from 0 (here "the cruise", by its partner, with a login).
1. In Catalogue, add a published product of Senchi's own that happens indoors: kind **Meal** (or Experience), per person, for example GH₵100, with a departure at the same time as the cruise's later one (14:00) every day. Call it "Test cooking class". Leave **Happens outdoors** off.
2. Book, each with your own allowlisted phone or email, at the cruise's later departure, and pay in full:
   - **W1**, 2 to 4 days ahead: one night at a Senchi room and the cruise on the second day (the last day).
   - **W2**, 2 to 4 days ahead: two nights at a Senchi room and the cruise on the second day.
   - **W3**, 2 to 4 days ahead: a day trip with the cruise only.
   - **W4**, 2 to 4 days ahead: a day trip with the cruise only, after setting the cruise's **Own cancellation terms** to the partner keeping 0% from 0 days (so its terms give it all back). Set the terms back after booking.
3. Wait for the next hour's run (17 minutes past) so each booking's cruise shows its forecast over the 1 km/h line.
   For E8 only: add a second outdoor product of the partner's, "the walk", with a 10:00 departure every day, the same **gate's pin**, **Happens outdoors** on and the wind line at `1`. Book **W5**, 2 to 4 days ahead: one night at a Senchi room, and the cruise and the walk on the second day.
4. Then set the cruise's (and the walk's) **Warn guests at wind of (km/h)** to `200` and save, so the next day counts as under the line until the next run re-checks it (real forecasts can't be ordered). Each booking keeps the warning it was given.

## A. The warning

### A1. The forecast on the booking page · 3 min · guest
**Steps:**
1. Open the booking page from your booking link, after the run in 0.

**Expected:** a yellow card "Weather on <the product>" says the wind (and any rain) forecast at its time, "Forecast from MET Norway, checked <day and time>. The partner confirms any move.", with **Other options** and **Keep <its time>**; **Move to <time>** shows only when another departure that day is under the line, which with a 1 km/h line is rare. Under **The day**, the stop shows its forecast in a yellow pill ("Rain … mm, wind … km/h" or "Wind … km/h").

### A2. One warning · 2 min · guest
**Steps:**
1. Check your phone and email after the run.
2. Wait for the next hour's run.

**Expected:** one text (and one email if you gave one): "<site name>: wind of … km/h forecast for <product>, <day> <time>. …" with your booking link. No second message after the next run.

### A3. Other options · 2 min · guest
**Steps:**
1. On the card tap **Other options**.

**Expected:** every other departure that day, each with its forecast and "Ask for this", "Also wet" or "Full" (a full one can't be tapped).

### A4. Keep the time · 2 min · guest
**Steps:**
1. On a second booking set up the same way, tap **Keep <its time>**.

**Expected:** the card goes; the pill under The day stays. No more warnings for that stop.

## B. Asking to move

### B1. Asking · 3 min · guest
**Steps:**
1. On the card tap **Other options**, then a departure that says "Ask for this" or "Also wet".

**Expected:** the card says "Move asked: I've asked them to move <product> to <time>. Your plan stays at <old time> until they say yes." The day still shows the old time.

### B2. Only one ask at a time · 2 min · guest
**Steps:**
1. Reload the page.

**Expected:** the card still says the move is asked; no Move or Other options buttons.

### B3. Nothing offered on the day · 3 min · guest
**Steps:**
1. Set up a booking as in 0 for today, at a departure later today, and wait for the next run.

**Expected:** the card shows the forecast and "Use Ask a person at the top if you'd like to change anything.", with **Keep** but no Move or Other options. The text says "Ask us if you'd like to change anything."

## C. The partner's answer

### C1. Told once · 3 min · backoffice
**Steps:**
1. As the partner, check the partner's business phone and the owners' email within a minute of B1.

**Expected:** one text and one email: "Weather: move <product> on <day> from <old> to <new>? (<booking code>)", with the link to the partner's Home. No guest name or number.

### C2. Yes · 3 min · backoffice
**Steps:**
1. As the partner's owner, open Home. Under "Weather: the guest asks to move this", tap **Yes, move it to <new>**.

**Expected:** "Moved to <new>". The guest's booking page now says "Moved: <product> is now at <new>." and The day shows the new time.

### C3. No · 3 min · backoffice
**Steps:**
1. On another booking, ask to move as in B1, then as the partner tap **No, keep <old>**.

**Expected:** the guest's card says "They can't move it: <product> stays at <old>." with **OK, keep <old>**, which closes the card. The stop can't be asked to move again.

### C4. A member can't answer · 2 min · backoffice
**Steps:**
1. Sign in as a member (not owner or admin) of the partner and open Home.

**Expected:** the move shows without Yes and No.

### C5. Nothing without the switch · 2 min · sysadmin
**Steps:**
1. Remove `NUXT_WEATHER_USER_AGENT` from staging and redeploy; wait for the next hour.

**Expected:** no new forecasts are saved and nothing is sent; what was already shown stays.

## D. A partner with no login: staff answer (#536, D229)

### D1. Asking when the partner has no login · 5 min · guest
**Steps:**
1. Set up as in 0 with a product whose partner has no login (skip step 3, or use another partner with no owner or admin), booked at its later departure, and wait for the run.
2. On the booking page tap **Other options**, then a departure that says "Ask for this" or "Also wet".

**Expected:** the card offers **Other options** and says "The partner confirms any move." (not "Use Ask a person…"). After the tap: "Move asked: I've asked them to move <product> to <time>. Your plan stays at <old time> until they say yes."

### D2. Staff told once · 3 min · backoffice
**Steps:**
1. Within a minute of D1, check the host owners' email (on staging, Platform → Outbox if it is held).

**Expected:** one email "Weather: move <product> on <day> from <old> to <new>? (<booking code>)" saying "<partner> can't answer here yet: call them, then record their yes or no on the booking before the day:" with the link to the booking's page, and "Nothing moves until you record a yes." No guest name or number. The partner gets no text or email.

### D3. Yes on the booking's page · 3 min · backoffice
**Steps:**
1. As the host's owner or admin, open the booking from the link in D2.
2. Under the stop, tap **Yes, move it to <new>**.

**Expected:** before the tap the stop says "Because of the weather the guest asks to move this to <new>. Call <partner>, then record their answer. Nothing moves until a yes." After it: "<product>: moved to <new>", "The guest is told by text and email."; the stop shows <new> and "Weather move to <new>: moved", and the history shows "Weather move: yes" by you.

### D4. The guest is told · 2 min · guest
**Steps:**
1. Within a minute of D3, check your phone and email, then open the booking page.

**Expected:** one text "<site name>: <product> <day> moved to <new>. <booking link>" and one email "<product> moved to <new>, <day>" saying "Good news: <product> on <day> now starts at <new>, as you asked." and that the price is the same. The booking page says "Moved: <product> is now at <new>." and The day shows <new>.

### D5. No on the booking's page · 4 min · backoffice
**Steps:**
1. On another booking set up as in D1, ask to move, then on the booking's page tap **No, keep <old>**.
2. Check the guest's phone within a minute.

**Expected:** "<product>: stays at <old>"; the stop shows "Weather move to <new>: not moved". The guest gets one text "<site name>: <product> <day> stays at <old>; it can't be moved. <booking link>", and the booking page says "They can't move it: <product> stays at <old>."

### D6. A member can't record · 2 min · backoffice
**Steps:**
1. Sign in as a member (not owner or admin) of the host and open a booking with a move waiting.

**Expected:** the stop shows the guest's ask without **Yes** and **No**.

## E. Keep the day dry: the choices (#590, D261)
On the booking page of W1 to W4 (section 0, test 01), before the cruise's day. Every price comes from the server; nothing is held or charged until everyone asked says yes.

### E1. The choices · 5 min · guest
**Steps:**
1. Open W2's booking page from its link.

**Expected:** under the weather card's buttons, **Keep <the cruise's weekday> dry** and "I've priced each one. Nothing moves or is charged until they say yes." Then:
- "<cruise> on <the next weekday> at <its time>", "Dry, wind … km/h" and **The same price** (inside a two-night trip it moves to the next day with no extra night);
- "Swap for Test cooking class", "Indoors · <day> <time>" and "GH₵<the class for 2> more" (inside 7 days the launch terms give nothing back for the cruise, so the class is added in full).

The button says **Pick one to ask** until one is picked.

### E2. One more night on the last day · 5 min · guest
**Steps:**
1. Open W1's booking page.
2. Pick the next-day choice.

**Expected:** "<cruise> on <the next weekday> at <its time>" with "· <the room> one more night, <the cruise's weekday>" and "GH₵<one night at the room> more · you pay it once they say yes". After picking it, the button says **Ask <partner> and Senchi Retreat** and under it "Both have to say yes, before anything is held or charged."

### E3. A day trip has no next day · 2 min · guest
**Steps:**
1. Open W3's booking page.

**Expected:** only the swap is offered under **Keep <weekday> dry**; there's no next-day choice (moving a whole day trip is staff's Change the date).

### E4. Asking · 3 min · guest
**Steps:**
1. On W2, pick the next-day choice and tap **Ask <partner>**.

**Expected:** the card says **Change asked**, "I've asked for <cruise> on <date> <time>.", a row "<partner> · the stop" with **Waiting**, and "The same price. Nothing moves or is charged until they say yes; your plan stays at <time> until then." The day still shows the old date.

### E5. Only one ask at a time · 2 min · guest
**Steps:**
1. Reload W2's page.

**Expected:** the card still says **Change asked**, with no choices, **Move to** or **Other options**.

### E6. Told once · 3 min · guest
**Steps:**
1. Within a minute of E4, check your phone and email.

**Expected:** one text and one email "Asked: <cruise> moved to <date> <time>" saying "I've asked <partner> for this: … Nothing moves or is charged until they say yes, and your plan stays as it is until then." with your booking link.

### E7. After a same-day move is declined · 5 min · guest
**Steps:**
1. Book another like W2, wait for the run, then ask to move the cruise to another time that day (B1).
2. As the partner, say **No, keep <old>** (C3).
3. Reload the booking page.

**Expected:** while the move waits, there's no **Keep <weekday> dry**. After the no, the card says "They can't move it: <cruise> stays at <old>." and under it **Keep <weekday> dry** with the next day and the swap.

### E8. Two stops on the last day, one more night · 15 min · sysadmin
**Steps:** On W5's booking page:
1. On the cruise pick the next day and tap **Ask**. Look at the walk's card.
2. Record every yes (F3, F4). Before paying, look at the walk's card again.
3. Pay the difference, then reload.
4. On the walk pick the next day, ask, and record the yes.

**Expected:** after 1 and 2: the walk's card says "One more night is already asked for with <cruise>. Once that's settled, I can ask to move this one too, if there's still time.", and offers at most swaps. After 3: two nights, and the walk is offered the next day with no word of another night. After 4: both stops are on the new day, the trip still has two nights, and the total went up by one night, not two (and by whatever the walk costs more that day).

### E9. Both stops on the last day at once · 15 min · sysadmin
**Steps:** On W5's booking page, before asking for anything (book W5 again if E8 has used it):
1. On the cruise's card look at the choices under **Keep <weekday> dry**.
2. Pick the one with both names and tap **Ask**. Look at the walk's card.
3. Record every yes (F3, F4), pay the difference, then reload.
4. Book W5 again, ask for both, and record the partner's **No**.

**Expected:** after 1: a choice "<cruise> and <walk> on <next weekday>", with each one's time, "with the same one more night. They move together or not at all.", and the price of one night (plus whatever the stops cost more that day). After 2: the walk's card says "<walk> moves with <cruise>, to <next day and time>. They move together or not at all." and offers nothing else. The partner is asked once, for both stops. After 3: both stops are on the new day at their own times, the trip has two nights, and the total went up by one night. After 4: both stops stay, nothing is charged, and each can be asked for again.

## F. The answers (#590, D261)
Partners with a login answer on their Home; for a partner with no login, or Senchi's own room or stop, Senchi's owners and admins record the answer on the booking's page.

### F1. On the partner's Home · 3 min · backoffice
**Steps:**
1. As the cruise partner's owner, open Home after E4.

**Expected:** a card "Weather: the guest asks for your stop on the next day", the heading "<cruise> moved to <date> <time>", the booking code, "Nothing changes unless you say yes. Then the places are held for the guest, and it's confirmed once they pay any difference.", and **Yes, we can** and **No, keep it as it is**. The partner was told once by text and email: "Weather change: move <cruise> to the next day? (<code>)".

### F2. The same price applies at once · 3 min · backoffice
**Steps:**
1. On F1's card tap **Yes, we can**.
2. Open W2's booking page.

**Expected:** the card says **Changed** and "<cruise> on <date> <time>."; The day shows the cruise on the next day; the total is the same. The guest gets one text and email "Changed: …".

### F3. Two to say yes · 5 min · backoffice
**Steps:**
1. On W1, ask for the next day (E2).
2. As the partner, say **Yes, we can**.
3. As Senchi's owner, open W1 in Bookings.

**Expected:** after step 2 the guest's card shows the partner's row as **Yes** and Senchi Retreat's as **Waiting**, and the guest gets "<partner> said yes …". In step 3 a **Weather changes** card shows "<cruise> moved to <date> <time>, with one more night", "GH₵… more", **Waiting for answers**, and the rows "<partner> · the stop on the next day: yes" and "Senchi Retreat · one more night: waiting" with **Yes** and **No**.

### F4. Staff record the last yes · 3 min · backoffice
**Steps:**
1. On F3's card tap **Yes** on Senchi Retreat's row.

**Expected:** the change says **Held: the guest pays** and "The guest pays GH₵<one night> by <time>, or it ends and the places go back." The time is 24 hours after the yes, or 2 hours before the cruise as it stands if that's sooner.

### F5. A no ends it · 4 min · backoffice
**Steps:**
1. On W3, pick the swap and ask.
2. As Senchi's owner, on W3's **Weather changes** card tap **No** on Senchi Retreat's row.
3. Open W3's booking page.

**Expected:** the change says **A supplier said no**. The guest's card shows "They can't do it: <cruise> stays at <time>, and nothing was charged." above the forecast, with the choices again; the guest gets one text and email "<cruise> stays on …".

### F6. A member can't record · 2 min · backoffice
**Steps:**
1. Sign in as a member (not owner or admin) of Senchi and open a booking with a change waiting.

**Expected:** the **Weather changes** card shows the change and its answers without **Yes** and **No**.

### F7. A car that now takes fewer people · 12 min · sysadmin
**Steps:**
1. In Catalogue, add a published product of a partner's, kind **Experience**, priced **per car** at GH₵400, **Max guests** 4, outdoors, with the cruise's place and a wind line of 1 km/h, at 14:00 every day with room for 3. Call it "Test open car".
2. Book it for 4 people on the second day of a two-night trip 2 to 4 days ahead, and pay in full. Wait for the next hour's run, then set its wind line to `200`.
3. Change **Max guests** on the product to 2, and open the booking page.
4. Pick the next day and ask. Open the booking in the back office, and record the partner's yes.
5. Pay on the booking page.

**Expected:** 3: under "Test open car on <the next weekday> at 14:00" it says "Dry, wind … km/h · now 2 cars (1 car booked)" and "GH₵400 more · you pay it once they say yes". 4: the **Weather changes** card says "Test open car moved to <date> 14:00, now 2 cars (1 car booked)" and GH₵400.00 more. 5: under Stops it says "2 cars" at GH₵800.00, and the next day has room for one car.

### F8. A paid stay with a goodwill refund and orders from the flat · 15 min · sysadmin
**Steps:**
1. Book a flat with a card for 2 nights from today, with the cruise tomorrow, and pay in full. From the flat's card order two things and pay for them.
2. In System → Payments, refund GH₵50 of the stay's own payment.
3. Once the cruise shows its forecast over the line (0, 01), ask for the next day, and record the partner's yes.
4. Open the booking page, then the booking in the back office.
5. In the host's app mark one thing seen, then say you can't do it.

**Expected:** 3: it applies at once, at the same price. 4: the booking is still **Paid**; the page has no **Left to pay**, and the back office says **Left to pay** GH₵0.00. 5: both work; with two-step sign-in on, exactly what was paid for it goes back.

### F9. A swap says how many it is for · 6 min · backoffice
**Steps:**
1. Book the cruise as W3, for 4 people, and wait for its warning (section 0, test 01). On its booking page pick **Swap for Test cooking class** and ask.
2. As Senchi's owner, open the booking and read its **Weather changes** card. Tap **No** on Senchi Retreat's row.
3. In Catalogue set the class's **Priced** to **Per group**, ask for the swap again, and read the card. Put **Per person** back.

**Expected:** 2: "<cruise> swapped for Test cooking class for 4 people, <day> <time>". 3: "… for 1 group (4 people), <day> <time>". The guest's own card says "Test cooking class, <day> <time>", with no number.

### F10. One more night in two flats · 20 min · sysadmin
**Steps:**
1. Signed in as an 82Brands sys-admin, open `/plan/anniversary-or-birthday` and tap **+** until Who is **9**. Tap **Stay the night**, take the other stops off and add the cruise on the last day, at its later departure. Pick a day 2 to 4 days ahead when F1 and F2 are free, that night and the next. Book it and pay in full.
2. Set the cruise's wind line to `1`, wait for the next hour's run, then set it to `200` (section 0, test 01, steps 3 and 4).
3. On the booking page read the next-day choice, and ask for it.
4. As Senchi's owner, open the booking, read the **Weather changes** card and say **Yes** on each row.
5. As the guest, pay.

**Expected:** 3: "F1, the big flat and F2, a flat for two: one more night each, <weekday>", at one night in both, with the button **Ask <partner> and Senchi Retreat**: Senchi once, for both flats. 4: "… with one more night at F1, the big flat and F2, a flat for two", then **Held: the guest pays**. 5: the trip is a night longer, with "F1, the big flat · one more night" and "F2, a flat for two · one more night" on the booking. Had F2 been taken that night, step 3 would offer no next day.

## G. Paying, the deadline and money back (#590, D261)

### G1. Held for you · 3 min · guest
**Steps:**
1. After F4, open W1's booking page and check your phone and email.

**Expected:** the card says **Held for you until <day, time>**, "<cruise> on <date> <time>, with one more night is yours once you pay GH₵<one night>.", **Pay GH₵<one night>**, and "Not paid by <day, time>? The plan stays on <its day> <time>, nothing is charged, and the places go back." The total and The day haven't changed. One text and email "Held for you until …: pay GH₵… to keep it".

### G2. Paying applies it · 5 min · guest
**Steps:**
1. On G1's card tap **Pay GH₵…** and pay on Paystack's test page.
2. Back on the booking page, wait a few seconds and reload.

**Expected:** the card says **Changed**. The day shows the cruise on the next day and "<room> · one more night" on the night before it; the trip ends a day later; the total is up by GH₵<one night> and the booking is paid. One text and email "Changed: …". Back office: the change says **Done**.

### G3. Not paid in time · 5 min · sysadmin
**Steps:**
1. Book another like W1, ask for the next day, and have both say yes (F3, F4).
2. Don't pay. Wait until the time shown passes (or have it brought forward on staging), then a minute more.

**Expected:** the card shows "The time to pay ran out: <cruise> stays at <time>, and nothing was charged." with the choices again; the guest gets one text and email "The time to pay ran out, so …"; the change says **Ended (not paid in time)**; the places are free again.

### G4. A cheaper swap gives money back · 6 min · backoffice
**Steps:**
1. On W4 (its cruise's own terms give it all back), pick **Swap for Test cooking class** and ask.
2. As Senchi's owner, tap **Yes** on Senchi Retreat's row.
3. Open W4's booking page.

**Expected:** the choice showed "GH₵<cruise − class> less · GH₵<cruise> of <cruise> back by its terms". After the yes it applies at once: the guest's page says **Changed**, "<cruise> swapped for Test cooking class, <day> <time>." and "GH₵<cruise − class> back to you by the terms. I'll tell you when it's on its way."; The day shows the class instead of the cruise; the total is the class's price.

### G5. Sending it back needs two-step sign-in · 4 min · backoffice
**Steps:**
1. On W4's **Weather changes** card, tap **Send GH₵…** with two-step sign-in off, then on.
2. Confirm.

**Expected:** with two-step sign-in off, "Not sent" and "Turn on two-step sign-in in Settings → Security before you send a refund". With it on, a confirm "GH₵… goes back to how the guest paid. It can't be undone. Needs two-step sign-in."; after **Send**, the card says "GH₵… sent back <time>" and the button goes; the guest gets "GH₵… on its way back to you". Senchi's owners were emailed "Send a refund of GH₵… (<code>)" when it applied.

### G6. The partner whose stop is swapped out is told · 3 min · backoffice
**Steps:**
1. After G4, check the cruise partner's owners' email (or, for a partner with no login, Senchi's owners' email).

**Expected:** one email "Cancelled: weather change (<code>)" saying "<cruise> on <day> <time> was swapped for an indoor stop because of the weather, so the guests won't come. What your terms keep for it is on your payout list." For a partner with no login, Senchi's owners get it as "Tell <partner>: Cancelled: weather change (<code>)".


## H. System → Weather: the calls as settings (#651, D268)

Worked out with `scripts/weather-change-check.mjs` (section H) on the production build, 19 Dec 2026. Put every setting back to its default at the end (H10): other sections expect the defaults.

### H1. The page and its defaults · 3 min · sysadmin
**Steps:**
1. In the platform organisation, open **System → Weather**.

**Expected:** a **Weather changes** card with seven settings, each with "Default …" under it: **A payment after the deadline, or a second one for the same change**: Refund it in full by itself; **Groups paying in shares**: Not offered: ask a person (or **Offered: the organiser pays what is more**, or **Offered: each pays their part of what is more**); **Time to pay a dearer change after the last yes**: 24 hours (1 hour to 72 hours); **…but never later than this before the stop**: 2 hours (0 hours to 24 hours); **What a swap gives back for the dropped stop**: Its own terms on the day; **Indoor swaps offered**: 3 (0 to 5); **Times a stop can move to the next day**: 1 (0 to 2). **Review and save** is greyed out and it says "Nothing changed". **History (0)** opens to "No changes yet: these are the defaults."

### H2. Saving needs two-step sign-in and a reason · 4 min · sysadmin
**Steps:**
1. With two-step sign-in off, set **Time to pay** to 6 and tap **Review and save**, write "Test" as the reason and tap **Save**.
2. Turn two-step sign-in on and save again, with an empty reason, then with "Testing H2".

**Expected:** 1: "Not saved" and "Two-step sign-in required". 2: the review lists "Time to pay a dearer change after the last yes: 24 hours → **6 hours**"; **Save** stays greyed out until the reason has 3 letters; after it, "Weather changes saved" and History shows the time, your name, "Testing H2" and "Time to pay a dearer change after the last yes: 24 hours → 6 hours". System → Activity has **rules.settings_changed** for rules.weather.

### H3. Bounds, and a choice that shows a field · 3 min · sysadmin
**Steps:**
1. Try to type 73 in **Time to pay**, 6 in **Indoor swaps offered** and 3 in **Times a stop can move**.
2. Pick **What a swap gives back** → **A set percentage**.

**Expected:** 1: each field stops at its top (72, 5, 2). 2: a **Percentage given back** field appears, from 0% to 100%, default 100%; it hides again for the other two choices.

### H4. Someone else saved first · 3 min · sysadmin
**Steps:**
1. Open System → Weather in two tabs.
2. In the first, change **Indoor swaps offered** to 2 and save with a reason.
3. In the second, change **Times a stop can move** to 2 and save.

**Expected:** the second is "Not saved": "Someone saved weather changes since you opened them. Open them again to see their change." After a reload it shows 2 swaps, and saving then works.

### H5. Time to pay follows the setting · 8 min · sysadmin
**Steps:**
1. Set **Time to pay** to 6 hours (reason "H5").
2. Book another like W1 (01), ask for the next day, and have both say yes (F3, F4).

**Expected:** the card says **Held for you until** 6 hours after the last yes (not 24), and the text and email say the same time.

### H6. A change keeps the rules it was asked under · 8 min · sysadmin
**Steps:**
1. With **Time to pay** at 24 hours, book another like W1 and ask for the next day; don't answer yet.
2. Set **Time to pay** to 6 hours and save.
3. Have both say yes.

**Expected:** **Held for you until** is 24 hours after the last yes: the change was asked under 24 hours. A change asked after step 2 gets 6 (H5).

### H7. A swap gives back in full · 6 min · sysadmin
**Steps:**
1. Set **What a swap gives back** to **Always in full (the host bears it)**.
2. Book another like W3 (a day trip, the cruise only, inside 7 days, no own terms), pay in full, and open **Keep <day> dry**.

**Expected:** **Swap for Test cooking class** shows "GH₵<cruise − class> less · GH₵<cruise> of <cruise> back": all of it, where the launch terms (W3 under the defaults) gave nothing back and showed "GH₵<class> more". If asked and applied, the cruise's partner's payout list still shows what its terms keep.

### H8. Swaps and the next day off · 4 min · sysadmin
**Steps:**
1. Set **Indoor swaps offered** to 0 and **Times a stop can move to the next day** to 0.
2. Open H7's booking page (or W1's).

**Expected:** **Keep <day> dry** offers no swaps, and the next day says "Moving to the next day isn't offered here. Ask us if you'd like to change the date." The same-day departures (section A) are unchanged.

### H9. A late payment left for the host · 10 min · sysadmin
**Steps:**
1. Set **A payment after the deadline…** to **Raise it for the host to refund**.
2. Book another like W1, ask for the next day, have both say yes, and open **Pay GH₵…** but don't finish it.
3. Wait until **Held for you until** passes (or have it brought forward on staging), then pay on Paystack's test page.
4. As Senchi's owner, open the booking in the back office; then tap **Refund GH₵…** with two-step sign-in off, then on, and confirm.

**Expected:** 3: nothing changes on the plan and no refund is sent by itself; Josh gets a money attention email saying it waits for the host's owners and admins; Senchi's owners get one email "Refund a payment of GH₵… (<code>)". 4: the **Weather changes** card shows "GH₵… paid (<reference>) bought nothing: refund it in full" with **Refund GH₵…**; with two-step sign-in off, "Not refunded" and "Turn on two-step sign-in in Settings → Security before you send a refund"; with it on, a confirm "GH₵… goes back to how the guest paid. It can't be undone. Needs two-step sign-in.", then "GH₵… refunded" and the line goes. Tapping again isn't possible; the refund shows on the booking's payments.

### H10. Put it back · 2 min · sysadmin
**Steps:**
1. Set every setting back to its default (H1) and save with the reason "Back to defaults".

**Expected:** "Nothing changed" afterwards, and History lists each change from H2 to H10 with its reason.

### H11. A set percentage back · 5 min · sysadmin
**Steps:**
1. Set **What a swap gives back** to **A set percentage** and **Percentage given back** to 50.
2. Open the booking page from H7 (or book another like W3) and open **Keep <day> dry**.

**Expected:** **Swap for Test cooking class** shows "GH₵<cruise − half the cruise − class>" more or less, with "GH₵<half the cruise> of <cruise> back": half of what was paid for the cruise, rounded down to the pesewa.

### H12. Never later than the hours before the stop · 8 min · sysadmin
**Steps:**
1. Set **Time to pay** to 72 hours and **…but never later than this before the stop** to 12 hours.
2. Book another like W1 for 2 days ahead, ask for the next day, and have both say yes.

**Expected:** **Held for you until** is 12 hours before the cruise as it stands (its day at <time − 12 hours>), not 72 hours after the yes. With 0 hours, it would be the cruise's own start.

### H13. A second move to the next day · 10 min · sysadmin
**Steps:**
1. Set **Times a stop can move to the next day** to 2.
2. Book another like W2 (two nights, the cruise on the first day), move the cruise to the next day (asked, yes, applied).
3. Mark it over the line again (or wait for the next run with the low line), and open **Keep <day> dry**.

**Expected:** after the first move the next day is offered again, on the trip's last day with one more night at the stay. Set back to 1: "It has moved once already." and no next day.

## I. A group paying in shares (#642, D288)

Worked out with `scripts/weather-shares-check.mjs`, `tests/unit/booking/weather-shares.test.ts` and the production build, 24 Dec 2026. Expected amounts are for a cruise at GH₵263 a person and an indoor class at GH₵100 a person, for three people.

### I0. A group's booking · 20 min · sysadmin
**Steps:**
1. In Catalogue, set the test cruise (0) to GH₵263 a person and the test cooking class (01) to GH₵100, both at 14:00.
2. As in the groups plan, share a plan of 3 people for a day trip 5 days ahead with only the cruise, have the other two join and tap **I'm coming** (Ghana numbers on the allowlist get the texts), then book it, split it equally and pay all three shares of GH₵263.
3. Wait for the next hour's run so the cruise shows its forecast over the line. Do this for three groups, **S1**, **S2** and **S3**.

**Expected:** each booking is **Paid in full**, GH₵789.

### I1. Not offered by default · 2 min · guest
**Steps:** Open S1's booking page as the organiser.

**Expected:** The cruise's forecast, with no **Keep <day> dry**.

### I2. The organiser pays · 8 min · sysadmin
**Steps:** Set System → Weather, **Groups paying in shares** to **Offered: the organiser pays what is more**. As S1's organiser, pick the class, ask, and record Senchi's yes on the booking's page. Open S1's plan as another member. Then pay as the organiser.

**Expected:** The choice says "GH₵300 more · you pay it once they say yes". Once held: **Pay GH₵300**. The other member has nothing to pay. After paying: the class is in place of the cruise, the total is GH₵1,089, and the plan shows shares of GH₵563, GH₵263 and GH₵263, all **Paid**, and "Changed for the weather: …".

### I3. Each pays their part · 12 min · guest
**Steps:** (82Brands sets **Offered: each pays their part of what is more** first.) As S2's organiser, ask for the class; Senchi says yes. Read the text the other two get. One of them opens the plan and pays. Look at the booking page and the plan. The other pays, then the organiser.

**Expected:** The choice says "GH₵300 more · each of you pays a part once they say yes; yours is GH₵100". The text: "… Your part is GH₵100 by <time>, or nothing changes." The plan shows who has paid, with only your own amount (the organiser sees all); the booking page says "1 of 3 parts are in" and names nobody. After one part the day hasn't changed, and their receipt says it is their part of a weather change. After the third: the class is in, GH₵363 each, GH₵1,089 in all.

### I4. The organiser pays what is left · 6 min · guest
**Steps:** On another group like S2, after one member has paid, tap **Pay everything left, GH₵200** as the organiser and pay.

**Expected:** The change goes ahead at once. The shares: GH₵463 for the organiser, GH₵363 for the one who paid, GH₵263 for the one paid for.

### I5. A part missing · 10 min · sysadmin
**Steps:** On another group like S2, have one member pay their part. In staging's Supabase table editor, set the change's `hold_until` to a minute ago. Wait three minutes.

**Expected:** The cruise stays, the total and the shares are as they were, and that member's GH₵100 is refunded by itself, once. The organiser is told "Not every part came in time …". Staff see nothing to refund.

### I6. A cheaper change · 8 min · sysadmin
**Steps:** Set **What a swap gives back** to **Always in full**. As S3's organiser, ask for the class, record the yes, then tap **Send** on the booking's **Weather changes** card.

**Expected:** "GH₵489 less · back to each of you by your share". On the yes it applies at once: GH₵300 in all, GH₵100 each, still **Paid in full**. Sending gives GH₵163 back to each of the three, on their own payment, once.

### I7. Put it back · 1 min · sysadmin
**Steps:** Set both settings back to their defaults.

**Expected:** Saved. Changes already asked keep the choice they were asked under.
