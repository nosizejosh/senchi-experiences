# Senchi test plan: near you

Tests for near you and planning from abroad (#131, D182) and near you, next (#540, D262), and near you says where you are (#889, D382): where a guest starts from, travel times on Home, the /near pages, prices and clocks from abroad, the airport pick-up and the starting places by region. G was worked out with `tests/unit/catalogue/near-map.test.ts`, `scripts/flow-check.mjs` and the production build in Chrome at phone and laptop sizes (26 Dec 2026). Run them on staging on a phone. Report failures by number (A2, B3). Expected results were worked out by running the code, not by hand: A to C with `tests/unit/catalogue/near-you.test.ts` and the production build (16 Dec 2026); D and E with `tests/unit/catalogue/pickup.test.ts`, `scripts/pickup-check.mjs` and the production build in Chrome at phone and laptop sizes (19 Dec 2026).

## 0. Test data

### 0. Places on the products · 10 min · sysadmin
**Steps:**
1. In the back office, Catalogue, open each published experience and, under **Where guests meet**, set **The gate's pin**: the island cruise `6.2959, 0.0510` (Akosombo), the riverside meals and the resort day pass `6.221, 0.087` (Senchi). Tap **Save the gate** on each. The test stays and Senchi's flats get a place from the seed (Senchi, or Akosombo for Hilltop and Lakeside) if they had none.
2. Leave one published experience without a place.
3. In Catalogue, check **Kotoka arrivals to Senchi** from **Test driver: Airport Cars** is published (the seed adds it): **Picks up from the airport** ticked, Max guests 4, **Big bags a car** 4, **Children's seats** 1, **Minutes after landing** 45, guest price GH₵1,408 a car, and a schedule of 10 cars every day.

## A. Home

### A1. Choosing a place · 3 min · guest
**Steps:**
1. Open the home page. Beside **Near you** tap **Where are you starting from?**, then **Accra**.

**Expected:** the chip says "From Accra". Near you lists things closest first, each with "about 1 h 30 by road" (Senchi) or "about 1 h 40 by road" (Akosombo); the product without a place comes last with no time. Under the row: "Travel times are my estimate by road on an ordinary day; Friday evenings out of Accra can take an hour more." and a link "Everything by travel time from Accra".

### A2. Near me · 3 min · guest
**Steps:**
1. Tap the chip, then **Near me**, and allow your phone to share its place.

**Expected:** the chip names the nearest town ("Near …") and the times change to yours. The sheet stays open on "Your road from …" (G1). If you refuse, the sheet says "Location is blocked for this site. Allow it in your browser's site settings (in the installed app: its permissions), then tap Near me again. Or pick a place." and nothing changes (G11).

### A3. Kept on this phone · 2 min · guest
**Steps:**
1. Reload the page, then open it in a private window.

**Expected:** after the reload the same starting place and order (it may move after the page loads); the private window shows the usual order and "Where are you starting from?".

### A5. Just looking · 1 min · guest
**Steps:**
1. Choose Accra, then tap the chip again and tap the **×** (Close) at the top of the sheet.

**Expected:** the sheet closes and the chip still says "From Accra", in the same order.

### A4. Not sorting · 1 min · guest
**Steps:**
1. Tap the chip, then **Forget my place** at the bottom.

**Expected:** the usual order, no travel times, and "Where are you starting from?".

## B. A place's page

### B1. Bands · 3 min · guest
**Steps:**
1. Open `/near/accra`.

**Expected:** "Near Accra, by travel time" with the estimate line, **How far will you go?** (1 h, 2 h, 3 h, Any, with Any marked), and the band "1 to 2 hours" listing the Senchi things (about 1 h 30) and the Akosombo cruise (about 1 h 40). Stays are under "Worth a night". A line says how many things have no place yet ("… more things have no place on the map yet, so they aren't listed here."). At the bottom, links to the other places.

### B2. How far will you go · 2 min · guest
**Steps:**
1. Tap **1 h**, then **2 h**.

**Expected:** 1 h: "Nothing that close to Accra yet…" with **See everything**. 2 h: only the things up to 2 hours away (the meals and the cruise), no stays. The address shows `?within=1` and `?within=2`.

### B3. Another place, and one we don't have · 2 min · guest
**Steps:**
1. Open `/near/koforidua`, then `/near/nowhere`.

**Expected:** Koforidua lists the island cruise and the Senchi things, each "about 1 h by road", under "1 to 2 hours", with no Friday line under the heading (it shows only from Accra, Tema and the airport); `/near/nowhere` is the not-found page.

### B4. About an hour is within an hour · 1 min · guest
**Steps:**
1. Open `/near/koforidua?within=1`.

**Expected:** the island cruise and the Senchi meals and day pass, each "about 1 h by road" (not "Nothing that close to Koforidua yet"); no stays.

## C. Planning from abroad

### C1. Your money · 3 min · guest
**Steps:**
1. On the home page tap the chip, open **Planning from abroad?** and tap **Pounds (£)**.

**Expected:** the chip says "From Kotoka airport", with "Landing at Kotoka? When you plan, I'll put your airport pick-up first." (while no airport pick-up is published: "Landing at Kotoka? Use Ask a person at the top to arrange a pick-up."); prices on the cards show "(about £…)" beside the cedis, and so do experience pages and `/near` pages.

### C2. Your clock · 3 min · guest
**Steps:**
1. On a phone or laptop set to London time, open a booking page for a trip after 28 March 2027 (or set the computer's time zone to New York).

**Expected:** under The day: "Times are the plan, in Ghana time (GMT); each partner confirms theirs. Where you are, it is 1 hour ahead on the day." (New York: "4 hours behind"; a trip of two days or more: "on those days"). On a phone set to Ghana time, no clock line.

### C3. Back to cedis · 2 min · guest
**Steps:**
1. After C1, tap the chip, open **Planning from abroad?** and tap **Cedis only**. Reload.

**Expected:** the sheet closes, the chip still says "From Kotoka airport", and no "(about £…)" shows beside any price, after the reload too, even on a browser set to the UK.

### C4. A trip across a clock change · 3 min · guest
**Steps:**
1. On a laptop set to London time, plan a weekend with a stop on Saturday 27 March 2027 and a stop on Sunday 28 March, book it, and open its booking page.

**Expected:** "Where you are, the clocks change during the trip: the same as Ghana on Saturday 27 March, 1 hour ahead on Sunday 28 March." (the UK's clocks go forward early on the Sunday).

## D. Airport pick-up

Run these in a new private window each time (D1 needs a phone with no plan saved for the occasion), on a phone set to Ghana time unless the test says otherwise. Booking (D6) needs booking open on the site, or a sys-admin signed in.

### D1. Landing at Kotoka, the pick-up comes first · 5 min · guest
**Steps:**
1. On the home page tap **Where are you starting from?**, then **Kotoka airport** under Or a place.
2. Open `/plan/lake-day-out`.

**Expected:** the day opens at 12:00 with a card "AIRPORT PICK-UP · TEST DRIVER: AIRPORT CARS", **Kotoka arrivals to Senchi**, "Your driver tracks the flight and meets you at arrivals.", an empty **Flight number** and **Lands, Ghana time**, People 2, Children's seats 0, Big bags 2, "GH₵1,408 · A car for up to 4 and 4 big bags" and "Add the flight number and when it lands to book.". Under it "+ Someone else lands at another time", then "About 1 h 30 by road from the airport". The return transfer from Accra is gone, and I say: "You're landing at Kotoka, so your airport pick-up is first. I took out return transfer from Accra, since you're starting from the airport. Add your flight number and when it lands." Under the total: "Add each flight's number and time to book." and no Book button.

### D2. Your flight and bags · 3 min · guest
**Steps:**
1. After D1, type `kl589` in **Flight number** and tap away.
2. Set **Lands** to 16:20.
3. Tap **+** beside Big bags three times.

**Expected:** the flight reads "KL 589"; the card moves to 16:20 on the left; "GH₵2,816 · 2 cars for 2 people and 5 big bags"; the island cruise moves to 19:30 and, once you tap **Got it** on the hint, says "Your flight lands at 16:20, so this would run from 19:30 to 00:30. Take it out, or pick an earlier flight." in red; the riverside lunch moves to 01:00 with "Your flight lands at 16:20, so lunch would be at 01:00. Take it out, or pick an earlier flight.". The total is GH₵4,224 for 2, and "Add each flight's number…" has gone.

### D3. Not a flight number · 1 min · guest
**Steps:**
1. In **Flight number** type `123 45` and tap away.

**Expected:** "That doesn't look like a flight number. Try it like KL 589." under the box, which turns red; the flight isn't kept.

### D4. Someone else lands at another time · 5 min · guest
**Steps:**
1. After D2, tap **+ Someone else lands at another time**.
2. On the new card type `ba81` and set **Lands** to 07:05.
3. Tap **Remove this arrival** on it.

**Expected:** 1: the group becomes 3; under the first card, also at 16:20, a second, "AIRPORT PICK-UP · TEST DRIVER: AIRPORT CARS · ARRIVAL 2", People 1, Children's seats 0, Big bags 1, "GH₵1,408 · A car for up to 4 and 4 big bags", and "Add the flight number and when it lands to book." on it; the total is GH₵6,336 for 3 and "Add each flight's number and time to book." is back. 2: "BA 81"; it moves to the top at 07:05 with its own "About 1 h 30 by road from the airport" under it, then the 16:20 arrival with its drive; the island cruise is at 19:00, after the last car is in. 3: one card again, GH₵4,928 for 3; the group stays 3.

### D5. Children's seats · 2 min · guest
**Steps:**
1. On a card with 2 people, tap **+** beside Children's seats, then try it again.

**Expected:** it goes to 1, then the **+** is greyed out and the card says "This driver has 1 children's seat. For more, use Ask a person at the top." The price doesn't change.

### D6. Book with the flights · 6 min · guest
**Steps:**
1. Plan as D2 (one arrival, KL 589 at 16:20, 5 big bags), take out the cruise and the lunch, tap **Book** and pay as in the guest booking plan, B.
2. Open the booking page from the link.

**Expected:** the Book sheet lists the pick-up at 16:20 and holds the cars (the driver has 10 a day, so nothing waits for an answer). On the booking page, The day shows "Your airport pick-up" with "Flight KL 589, lands 16:20 · 2 people, 5 big bags" and "Your driver tracks the flight. If it changes, use Help to tell your host."; the bill has the pick-up at GH₵2,816.

### D7. Staff and the driver see the flight · 3 min · backoffice
**Steps:**
1. In the back office open the booking from D6 in **Bookings**.
2. In System → Organisations, invite an email you hold as an owner of **Test driver: Airport Cars** and accept it (as in the partner logins plan, 0). Signed in as it, open **Trips**.

**Expected:** 1: under Stops, the pick-up line says "Flight KL 589, lands 16:20 · 2 people, 5 big bags". 2: the trip's day lists "16:20 · Kotoka arrivals to Senchi", **Booked**, "2 cars · GH₵2,400 to you", and under it "Flight KL 589, lands 16:20 · 2 people, 5 big bags"; the same line is under the stop in **Coming up this week** on Home when the trip is within a week.

### D8. A late flight on a weekend · 3 min · guest
**Steps:**
1. Choose **Kotoka airport** on the home page, then open `/plan/romantic-weekend`.
2. Type `KL589` and set **Lands** to 16:20.

**Expected:** the pick-up is first in place of the return transfer from Accra; the cruise says "Your flight lands at 16:20, so this would run from 19:30 to 00:30. Put it on another day, or pick an earlier flight.", and tapping it offers another day. The card has day buttons (the trip's days) for when the flight lands.

### D9. Starting from Accra: no pick-up · 1 min · guest
**Steps:**
1. In a new private window choose **Accra** on the home page, then open `/plan/lake-day-out`.

**Expected:** the day starts with the return transfer from Accra at 07:00 as before; no pick-up card and no **Add the pick-up**.

### D10. A plan already on the phone · 3 min · guest
**Steps:**
1. In a new private window open `/plan/graduation` and change the number of people, so the plan is saved on the phone.
2. Go home, choose **Kotoka airport**, and open `/plan/graduation` again.
3. Tap **Add the pick-up**.

**Expected:** 2: the plan is as you left it, with "Landing at Kotoka? I'll put your pick-up first and time the day from your flight." and **Add the pick-up** above the day. 3: the pick-up is first and the return transfer from Accra is gone, with "Your airport pick-up is first. I took out return transfer from Accra, since you're starting from the airport. Add your flight number and when it lands, and I'll time the day from there."

### D11. Your clock from abroad · 2 min · guest
**Steps:**
1. On a phone or laptop set to New York time, plan as D1 and set **Lands** to 16:20.

**Expected:** under the times, "That's 11:20 on your phone's clock." (on a phone set to Ghana or London time in winter, no such line).

### D12. The product's settings · 4 min · backoffice
**Steps:**
1. In Catalogue open **Kotoka arrivals to Senchi**: set **Children's seats** to 0 and save.
2. In the planner, on a pick-up card, look at Children's seats; then put it back to 1 and save.
3. Set **Minutes after landing** to 70 and save; in a new private window plan as D2 (lands 16:20). Put it back to 45.

**Expected:** 1: the box under **Picks up from the airport** has **Big bags a car**, **Children's seats** and **Minutes after landing**; it saves. 2: the card says "This driver has no children's seats. For one, use Ask a person at the top." and its **+** is greyed out. On a product that isn't a transfer priced by the car, **Picks up from the airport** isn't shown. 3: the car leaves 70 minutes after landing, so the island cruise moves from 19:30 to 20:00.

## E. Starting places by region, and Homecoming

### E1. The starting places · 2 min · guest
**Steps:**
1. On the home page tap **Where are you starting from?**.

**Expected:** at the top, "Coming home for Homecoming? I'll start you at Kotoka" with "and plan from the moment you land." and **Start at Kotoka airport**; then Near me; then **Or a place** with Accra, Tema, Kotoka airport, Kumasi, Koforidua and Ho, a box **Another town** and **Set it on the map**; then Planning from abroad?. Once a place is chosen, the Homecoming card and these six give way to your road and the towns near you.

### E2. Start at Kotoka · 1 min · guest
**Steps:**
1. In the sheet tap **Start at Kotoka airport**.

**Expected:** the sheet closes; the chip says "From Kotoka airport", with "Landing at Kotoka? When you plan, I'll put your airport pick-up first." under Near you.

### E3. Homecoming starts at Kotoka · 6 min · sysadmin
**Steps:**
1. In System → Themes, edit Diaspora homecoming: give it the stops of the lake day out, make it bookable and publish (theme editing plan, E and F).
2. In a new private window (no starting place chosen) open `/plan/diaspora-homecoming`.
3. In another new private window choose **Accra** on the home page, then open `/plan/diaspora-homecoming`.
4. Put Diaspora homecoming back as it was (coming soon).

**Expected:** 2: the pick-up is the first stop, as in D1, in place of the transfer from Accra. 3: no pick-up and no **Add the pick-up**: the guest chose where they start.

## F. The flight home

Use a new private window, start at Kotoka airport as in D1, and open `/plan/lake-day-out`. The test driver's **Senchi to Kotoka departures** must be published.

### F1. The drop-off is offered, not added · 2 min · guest
**Steps:** Look above the day, before adding anything.

**Expected:** "Flying home after? I'll put the drive to the airport last and leave in time for your flight." with **Add the drop-off**. No drop-off is in the day yet.

### F2. The car's time comes from the flight · 4 min · guest
**Steps:**
1. Tap **Add the drop-off**.
2. Type `kl590` in its **Flight number** and tap away. Set **Leaves** to 21:40.

**Expected:** a card "AIRPORT DROP-OFF · TEST DRIVER: AIRPORT CARS" at 17:10 says "The car leaves at 17:10, in time to check in." and "GH₵1,408". Under it "About 1 h 30 by road to the airport", then "At the airport for the 21:40 flight" at 18:40. There is no drive back to Accra. The riverside lunch, in the evening until you say when you land, says in red "The car to the airport leaves at 17:10 for the 21:40 flight. Move this earlier, or take it out."

### F3. A flight just after midnight · 2 min · guest
**Steps:** On the drop-off tap the day marked **the morning after** and set **Leaves** to 00:30.

**Expected:** the car leaves at 20:00, and the day ends with "At the airport for the 00:30 flight the next morning" at 21:30.

### F4. Too late for the trip · 1 min · guest
**Steps:** Keep **the morning after** and set **Leaves** to 21:40.

**Expected:** in red, "The car for that flight leaves at 17:10 the day after your trip ends. Add a night, or use Ask a person at the top.", the drop-off follows the day's last stop with no flight named, and the day can't be booked.

### F5. A stop past the car · 3 min · guest
**Steps:** Go back to the trip's own day and set **Leaves** to 13:00.

**Expected:** the drop-off is at 08:30, and the lunch (and the cruise, once you tap **Got it** on the hint) says in red "The car to the airport leaves at 08:30 for the 13:00 flight. Move this earlier, or take it out." The day ends at the airport at 10:00.

### F6. The product's settings · 4 min · backoffice
**Steps:**
1. In Catalogue open **Senchi to Kotoka departures**.
2. Look at the two airport boxes, set **Minutes before the flight** to 240 and save. Wait up to 10 minutes, then do F2 again.
3. Empty it and save.

**Expected:** **Picks up from the airport** can't be ticked while the drop-off is. With 240 the car leaves at 16:10. Empty, it goes back to 17:10.

### F7. Booked: the guest and the driver · 8 min · sysadmin
**Steps:** Book F2's plan with the pick-up's flight filled in too, then open the booking page, and the driver's Trips.

**Expected:** the booking page has **Your drive to the airport**: "The car leaves at 17:10. Flight KL 590, leaves 21:40 · 2 people, 2 big bags". The driver's stop is at 17:10 with the same flight. The trip card you share shows 17:10 and no flight.

## G. Near you says where you are

Use a phone, or a laptop whose browser can say where it is. Expected times are for the products placed as in 0. In Chrome on a laptop you can pretend to be somewhere: press F12, then Ctrl+Shift+P, type "sensors", choose **Show Sensors**, and under Location choose **Other** and type the numbers.

### G1. Near me names the place · 3 min · guest
**Steps:**
1. In a new private window open the home page, tap **Where are you starting from?**, then **Near me**, and allow it. (Pretending: `5.6712, -0.0213`, which is Tema.)

**Expected:** the sheet stays open: "Your road from Tema", "I think you're in Tema.", and a road from "You, near Tema" up to the nearest three towns with things on, the furthest at the top, each with its time by road, what is there and its stays. The chip behind it says "Near Tema", and each card has the same time as its town on the road. Tapping a town goes to it: Stays test plan, D4.

### G2. Further out · 2 min · guest
**Steps:**
1. Pretend to be at `5.93, -0.03`, tap the chip, then **Near me**.
2. The same at `8.6, -1.2`.

**Expected:** 1: "Your road from Larteh", "I think you're about 5 km from Larteh.", and the chip says "Near Larteh, 5 km out". 2: "Your road from here", "I have no name for your area, but I can still work out the times.", and the chip says "From your area".

### G3. One tap puts it right · 1 min · guest
**Steps:**
1. After G1, look under **Not where you are? Tap your town** and tap **Ashaiman**.

**Expected:** the towns are Lashibi, Ashaiman, Tema New Town and Sakumono. The sheet closes with that one tap and the chip says "From Ashaiman".

### G4. Typing a town · 2 min · guest
**Steps:**
1. Tap the chip and type `dodo` in **Another town**, then tap the answer.
2. Tap the chip and type `kotoka`, then `zzz`.
3. Reload the page.

**Expected:** 1: "Dodowa, Greater Accra"; the chip says "From Dodowa". 2: "Kotoka airport, Greater Accra"; then "I don't know that place yet. Try a bigger town nearby, or set it on the map." 3: still "From Dodowa".

### G5. On the map · 4 min · guest
**Steps:**
1. Tap the chip, then **Set it on the map**.
2. Tap somewhere else, drag the map, then drag the pin. Tap **+** and **−**.
3. Tap **Use this place**. Then open the map again, move the pin and tap **Back**.

**Expected:** 1: a map with the coast, the lake, main roads and town names, and a pin on your place. 2: a tap moves the pin, and the name under the map changes with it ("Near Tema"); dragging the map moves only the map; taking the pin by its head moves it as far as your finger goes, and a tap on it moves nothing. **−** goes out to most of Ghana and then greys out; **+** stops at about 25 km across. 3: the chip says the name that was under the map. **Back** changes nothing.

### G6. Forget it · 1 min · guest
**Steps:**
1. Tap the chip, then **Forget my place**. Reload.

**Expected:** "Where are you starting from?", the usual order and no travel times, after the reload too.

### G7. In the planner · 2 min · guest
**Steps:**
1. After G1, open `/plan/lake-day-out` in a window with no plan saved.
2. Choose **Accra** on the home page and open it again.

**Expected:** 1: under **Return transfer from Accra**, "You start near Tema. This car leaves from Accra: to be collected closer, use Ask a person at the top." 2: no such line.

### G8. The two distances · 4 min · sysadmin
**Steps:**
1. In System → Planner, **Travel estimates**, set **Say how far out from** to 1 km and save. On the home page pretend to be at `5.70, -0.05` and tap **Near me**.
2. Set **Name a guest's spot by a town within** to 5 km, save, and do G2's second step, then pretend to be at `6.0, 0.1`.
3. Put both back (25 km and 5 km).

**Expected:** 1: the chip says "Near Ashaiman, 2 km out" (with 5 km, "Near Ashaiman"). 2: both say "From your area"; with 25 km the second says "Near Somanya, 17 km out".

### G9. In Accra, and at the airport · 3 min · guest
**Steps:**
1. Pretend to be at `5.572, -0.211` (Circle, in Accra), tap the chip, then **Near me**. Open `/plan/lake-day-out` in a window with no plan saved.
2. Go back to the home page, tap the chip, then **Kotoka airport** beside the towns.

**Expected:** 1: "Your road from Osu", and the line under Near you mentions Friday evenings. In the planner nothing under **Return transfer from Accra** says the car leaves from Accra. 2: the sheet closes; "From Kotoka airport", with "Landing at Kotoka? When you plan, I'll put your airport pick-up first."

### G10. Near me from abroad · 1 min · guest
**Steps:**
1. In a new private window pretend to be at `51.5, -0.12` (London), tap the chip, then **Near me**.

**Expected:** "You look too far away to come by road. Under Planning from abroad, choose your money and I'll start you at Kotoka airport.", and **Planning from abroad?** opens. The chip still says "Where are you starting from?".

### G11. Blocked, off, or too slow · 3 min · guest
**Steps:**
1. On a phone, block location for the site (Chrome: ⋮ → Settings → Site settings → Location → the site → Block), open the home page and tap the chip.
2. Tap **Near me**.
3. Allow the site again, switch the phone's location off, and tap **Near me**.

**Expected:** (1) under **Near me** the hint already reads "Location is blocked for this site: allow it in your browser's site settings, or pick a place." (2) The phone does not ask; the red line reads "Location is blocked for this site. Allow it in your browser's site settings (in the installed app: its permissions), then tap Near me again. Or pick a place." and the chip still says "Where are you starting from?". (3) The hint reads "Your phone has already allowed it. I keep only the area, on this phone." and the red line reads "Your phone couldn't find where you are. Check that location is on, or pick a place." (or, after ten seconds, "That took too long. Try again, or pick a place.").

## H. Finding a place by typing it (#1270)

### H1. With our own list · 3 min · guest
**Steps:**
1. On the home page tap the chip and type `Accra Mall`. Clear it and type `GA-183-8164`. Clear it and type `ada`.
2. Tap **Ada Foah**.

**Expected:** 1: "I don't know that place yet. Try a bigger town nearby, or set it on the map."; then "I can't read a GhanaPost GPS address yet. Type the area, or set it on the map."; then **Ada Foah**, Greater Accra. The box says **Another town**. 2: the chip says "From Ada Foah".

### H2. Choosing who answers · 5 min · sysadmin
**Steps:**
1. In System → Planner, under **Finding places and roads**, read the line below the card.
2. Choose **Mapbox** (with no Mapbox key in Railway), give a reason and save. Read the line again, then do H1's first step.
3. Put **Our own list of towns and the straight line** back.

**Expected:** 1: "Our own list answers. Nothing a guest types to find a place leaves their phone." 2: "The company chosen has no key in Railway, so our own list is answering.", and H1 is unchanged. 3: the first line again, and both changes in the card's history with your reason.

### H3. A landmark, once a company is on · 4 min · guest
**Steps:**
1. Once Josh says a company is on, tap the chip and type `Accra Mall`.
2. Tap it. Read the chip and the cards, then tap the chip again.
3. Reload the page.

**Expected:** 1: under the box, "What you type here is also looked up with …", the company's name, "and so is the road from a place you choose"; places with where each is, and the company's credit under them. 2: "From Accra Mall"; every card with a place has a time; the road in the sheet ends at "You, at Accra Mall", with the same times as the cards. 3: with OpenStreetMap still "From Accra Mall"; with Google or Mapbox, the nearest town instead.

### H4. Near me, with a company on · 4 min · guest
**Steps:**
1. After H3, tap **Forget my place**, tap the chip again and read the line under **Near me**.
2. Tap **Near me**, and look at the cards.
3. Tap **Set it on the map**, put the pin on another town, read the line above **Use this place**, and tap it.
4. Open the privacy notice and find **Near me**.

**Expected:** 1: "… I keep only the area, to about a kilometre, and look up the road from it with …" and the company's name (with our own map server: "and work out the road from it on my own map server"). 2: the chip says "Near" and a town, as in G1, and the times on the cards may move a little once the real road is known. 3: the same line, then the chip and the times for the new place. 4: it names the company (with our own map server, "in our own copy of OpenStreetMap"), and says we ask how long the road is from the area Near me found.
