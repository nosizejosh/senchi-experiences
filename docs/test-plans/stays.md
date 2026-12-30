# Senchi test plan: stays

Finding a place to stay by how long it takes to reach by road (issue #1270): the public API and the tools AI assistants use (A, B; D469), and the screens (C to F; D470): the Stays door, Tell me and the road, the planner, and the pages search engines read. Expected figures come from running the code against the seed catalogue; where staging's catalogue has changed since, the site is the yardstick: `/near/accra` shows the same times.

## 0. Test data

### 01. Open the address · 1 min · guest
**Steps:** On a laptop, open the staging site and add `/api/v1/stays` to its address. For section B, add the connector as in "Senchi test plan: AI agents", test 01.

**Expected:** A page of text (JSON) that begins with `{"stays":[`. No stay has `travel`, as you haven't said where from.

## A. The public API: stays by road from a place

Type each address after the staging site's own.

### A1. From Accra, nearest first · 3 min · guest
**Steps:** Open `/api/v1/stays?near=accra`, and `/near/accra` in another tab.

**Expected:** `near` is Accra. The `minutes` in each `travel` never go down as you read on. With the seed: Senchi's flats and the riverside room 110, the hilltop chalet 120, and `/near/accra` says "about 1 h 50" and "about 2 h" for the same ones.

### A2. Only what is close · 3 min · guest
**Steps:** Open `/api/v1/stays?near=akosombo&within_minutes=20`, then `/api/v1/stays?near=accra&within_minutes=60`.

**Expected:** The first has only stays with 20 minutes or fewer (with the seed: the lakeside family room and the hilltop chalet at 0, the weekend cabin and the riverside room at 20; no Senchi flat, which are 25). The second ends `"stays":[]`: an empty list, not an error.

### A3. A town, however it is written · 3 min · guest
**Steps:** Open `/api/v1/stays?near=Cape Coast`, then `?near=cape-coast`, then `?near=Cape Coast, Ghana`.

**Expected:** The same answer each time, `near` Cape Coast.

### A4. Part of a name · 2 min · guest
**Steps:** Open `/api/v1/stays?near=akim`, then `?near=nkwanta`.

**Expected:** Error 400 both times: "near could be more than one place: Akim Oda (Eastern), Akim Swedru (Eastern). Send the whole name of one.", then "near isn't a place we know by that name. Did you mean Duayaw Nkwanta (Ahafo)? Send its whole name."

### A5. A spot on the map is rounded · 3 min · guest
**Steps:** Open `/api/v1/stays?near=5.60371,-0.18702`.

**Expected:** `near` has 5.6 and -0.19, and the longer numbers are nowhere in the answer. The stays are in the same order as from Accra.

### A6. What it can't use · 4 min · guest
**Steps:** Open each: `?near=nowhere`, `?near=51.5,-0.12` (London), `?within_minutes=60`, `?near=accra&within_minutes=1h`, all after `/api/v1/stays`.

**Expected:** Error 400 each time, and `message` says what to send without repeating what you typed (`url` is the address you opened). London's says to use kotoka-airport for someone flying in.

### A7. Experiences too · 3 min · guest
**Steps:** Open `/api/v1/experiences?near=accra&kind=experience`, then `/api/v1/experiences?kind=experience`.

**Expected:** The first has `near` and a `travel` on each with a place, nearest first. The second has neither, as before.

## B. An AI assistant finds a stay

In a new chat with the connector on.

### B1. Within a time of a town · 4 min · guest
**Steps:** Ask: "Find me somewhere to stay within half an hour of Akosombo."

**Expected:** Search\_stays with near and within\_minutes 30. Every stay it names is 30 minutes or less in the tool result, and it says the times are estimates ("about"). It never calls Senchi Retreat lakeside or waterfront.

### B2. Nothing that close · 3 min · guest
**Steps:** Ask: "Any stays within 30 minutes of Wa?"

**Expected:** It says there are none that close, and names no stay as if there were.

### B3. A place it must ask about · 3 min · guest
**Steps:** Ask: "Stays near Akim, please."

**Expected:** The tool answers that Akim could be Akim Oda or Akim Swedru. Claude asks which one, or says which it chose.

## C. The Stays door

Do C on a phone, in a new private window, with places set on the products (Near you test plan, 0). "Usual place" is Senchi and the Volta. Prices are the test lodges' for this weekend; a booked stay moves "from" up.

### C1. The door, before choosing · 2 min · guest
**Steps:** Open the home page and tap **Stays**. Then open `/?start=stays&nights=1`.

**Expected:** "Where to, and when?", then one box: **Senchi and the Volta**, this weekend's days, "2 nights, 2 guests" and **Change**. The address is `/stays` with the days in it. Each card says only its town ("Senchi"). The second address becomes `/stays` with 1 night.

### C2. Pick a town · 3 min · guest
**Steps:** Tap the box. Read **Where**, tap **Akosombo**, then **Show stays**.

**Expected:** "Where and when?" with **Anywhere on the Volta, 11**, **Senchi, 9**, **Akosombo, 2** and **Somewhere else**. With Akosombo, "Fri to Sun" goes from GH₵1,526 to GH₵2,112. The page then has "In Akosombo", 2 stays, and "20 min down the road, in Senchi" with the rest; a Senchi card says "about 20 min from Akosombo". The address doesn't say Akosombo.

### C3. Say it · 3 min · guest
**Steps:** In the sheet's box type each and send: `Akosombo, from friday`; `near Kumasi next weekend`; `near atlantis`.

**Expected:** "Got it: Akosombo, Fri … to Sun …, 2 nights."; "Got it: Kumasi, …", and the foot adds "in Akosombo, the nearest I have"; then "I didn't catch a place, a day or how many of you. Try "Akosombo, from Friday for four of us"." and nothing changes.

### C4. Somewhere else, with nothing near · 3 min · guest
**Steps:** Tap **Somewhere else**, type `kuma`, tap **Kumasi**, **Show stays**. Then tap **Show stays in Akosombo**.

**Expected:** "I have nowhere within 2 h of Kumasi yet. The nearest are in Akosombo, about 4 h 20 by road.", the button, and Ask a person. The button shows Akosombo's stays and the box says Akosombo.

### C5. Filters and the map · 4 min · guest
**Steps:** With Akosombo chosen, try the first filter (how far), **Spend** and **Feel**, then put them back. Tap **Map**, then a pin.

**Expected:** Each narrows the list at once, or says nothing here is like that. The map has a pin on Akosombo and one on Senchi with how many stays each has; a tap lists them under it, each opening its page. The map says it is roughly right.

### C6. Kept, and on a stay's page · 2 min · guest
**Steps:** On the home page set **Where are you starting from?** to Accra. Open F2's page. Close the browser, open the site again.

**Expected:** F2 says "Senchi, about 1 h 50 from Accra", the same time as `/near/accra`. Both places are still there after reopening.

### C7. The filters without a price set to tell apart · 2 min · backoffice
**Steps:** In the Catalogue look at which published stays are marked quiet or lively. If none is, open the Stays door.

**Expected:** With none marked, there is no **Feel** filter: a filter that would do nothing isn't shown.

## D. Tell me, and the road

### D1. A town while typing · 2 min · guest
**Steps:** In Tell me on the home page type `A quiet weekend near ako`.

**Expected:** Under the box, **Akosombo**, Town, Eastern Region. Tapping it finishes the word. At two letters nothing is offered.

### D2. What I understood · 4 min · guest
**Steps:** Send `A quiet weekend near Akosombo`. Tap the chip **This weekend**, choose **Next weekend**. Tap **Starting from?**, type `tema`, tap **Tema**.

**Expected:** Chips **Near Akosombo**, **This weekend**, **Quiet**, **Starting from?**; "A quiet weekend near Akosombo. Pick one and I'll plan it."; then the occasions, **Stays near Akosombo** ("11 free this weekend, 2 of them in town"), Make it yours and Ask a person. The words at the top change to next weekend. The last chip says **From Tema**, and Tema isn't put in the words.

### D3. Into the other door · 2 min · guest
**Steps:** From D2 tap **Stays near Akosombo**.

**Expected:** The Stays door on Akosombo, next weekend. The address has the days and not the town.

### D4. Tap a town on the road · 3 min · guest
**Steps:** On the home page tap the chip beside Near you. Tap **Akosombo** on "Your road from Tema".

**Expected:** Each town has its time, what's on and its stays ("2 stays"). The sheet closes; the heading says **Near Akosombo**, with **From Tema, about 1 h 40** and a chip to let Akosombo go; cards say "in Akosombo" or "about 20 min from Akosombo"; **Make it a night?** shows a stay there.

### D5. Forget both · 1 min · guest
**Steps:** Tap the chip, then **Forget my place**. Reload.

**Expected:** "Near you" and "Where are you starting from?". The Stays door is on the usual place.

### D6. From an occasion's page · 2 min · guest
**Steps:** On Lake day-out's page open **Tell me in your own words**, type `near Akosombo next weekend` and send.

**Expected:** The same chips and the same Stays row as D2.

### D7. Said other ways · 4 min · guest
**Steps:** Send each: `we live in Tema and want Senchi`; `Akosombo weekend for two`; `Accra to Ho`; `A quiet weekend near Akosombo for four of us in March`; `a party for my Kumasi colleagues`.

**Expected:** **Near Senchi** and **From Tema**; **Near Akosombo** and **This weekend**; **Near Ho** and **From Accra**; **Near Akosombo**, the first weekend of March and **Quiet**, and the Stays row counts for four and those nights. The last has no place: **Where?**. No town is in the address of any tile.

### D8. Far from everything I have · 2 min · guest
**Steps:** Send `near Kumasi`, close the sheet and look at Home. Then tap **Romantic weekend** from the sheet.

**Expected:** The heading says **Closest to Kumasi**. The planner says "This day is about 4 h 20 from Kumasi." with **See stays near Kumasi**.

## E. The planner: a bed near what you're doing

### E1. The towns on the pass · 2 min · guest
**Steps:** Open `/plan/romantic-weekend` in a new private window.

**Expected:** The pass names the towns in order. With the cruise at Akosombo and dinner at Senchi: "Accra, Akosombo, Senchi", the drive "About 2 h to Akosombo", and the free time after the cruise starts "About 20 min to Senchi, then …".

### E2. Why this bed · 3 min · guest
**Steps:** Read the stay's card and tap it. Read **Stay near what you're doing**, tap **See them on the map**, then another stay.

**Expected:** "I picked it: sleeps 2, made for this kind of trip, 10 min from dinner and 25 min from the cruise." The sheet says "Your stops are 20 min apart, so a bed near one is close to both.", Cruise then Dinner with 20 min between, and the stays with their distances, mine marked **My pick**. The map has a pin on each town. The stay you tap takes its place, with Undo.

### E3. Ask for closer · 3 min · guest
**Steps:** In the talk box send `Somewhere closer to the cruise`; Undo; then `closer please`.

**Expected:** "Family room for three is closer: right by the cruise." and the bed changes, no stop is added. After Undo the first bed is back. Then "Closer to what? Name a stop, like "closer to the cruise"."

### E4. A booking keeps its drive · 8 min · guest
**Steps:** Book E1's plan and pay. As a sys-admin set **Average speed on the way** to 30 km/h in System → Planner. Open the trip's card from the booking page, and a new plan. Put the speed back.

**Expected:** The card's times are what you booked. The new plan's drive is longer ("About 3 h 50 to Akosombo").

### E5. Near, but not the bed · 2 min · guest
**Steps:** In the talk box send `add lunch near the cruise`, then `move dinner to 7pm`.

**Expected:** The lunch is added and the dinner moves. The bed doesn't change.

## F. The pages search engines read

### F1. Stays near a town · 3 min · guest
**Steps:** Open `/stays/near/akosombo`, `/stays/near/accra`, then `/stays/near/atlantis`.

**Expected:** "Near Akosombo I have 2 stays in Akosombo and 9 stays in Senchi (about 20 min by road). Prices start at GH₵704 a night."; for Accra, Senchi first at about 1 h 50, then Akosombo at about 2 h; then the lost-boat page. **See what's free for your dates** opens the Stays door on that town.
