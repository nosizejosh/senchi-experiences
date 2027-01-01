# Senchi test plan: the guide

Tests for the atlas's public pages: the way in, a place's page, the map, Tell me when, and putting a place up (#1128, D514 to D516). Expected results were worked out by running the production build (`scripts/guide-check.mjs`, 1 Jan 2027). Report failures by number (A2, B1).

## 0. Test data

### 0. Three places and the switch · 15 min · sysadmin
**Steps:**
1. In **System → Atlas** have three entries in the area **Senchi to Akosombo**, each with a pin, a contact, and **Who may say yes** set to yes with today's date. One is **On the water**, checked with them, and no scout's. One is **Food**. One is **On the water**, has the word fishing in its title, and is booked as something already published.
2. On each, under **On the guide**, write the words, save, and press **Put it on the guide**.
3. At the foot of the Atlas page switch **The guide is** to **On**, with a reason.
4. Open `/guide`.

**Expected:** 2: each says **On**, and until step 3 `/guide` is Page not found. 4: "What do you feel like near Akosombo?"

## A. Finding something

### A1. The way in · 3 min · guest
**Steps:**
1. Open `/guide` on your phone.
2. Tap **On the water**, then tap it again.

**Expected:** 1: a tile for each kind with how many places, then "I know three places here. One you can book today." with the one you can book first. 2: "I know two places on the water. One you can book today." and only those; the second tap shows all three again.

### A2. Saying it · 3 min · guest
**Steps:**
1. Tap **Or just tell me what you're after** and type `fishing with the boys on Saturday, four of us`.
2. Tap **Show me**.
3. Look at the address.

**Expected:** 1: "What I heard" shows Fishing, Saturday's date and 4 of us as you type. 2: those are chips above the answer, and a place you can book says **Add it to Saturday**. 3: it has fishing, the date and 4, and no word of "the boys".

### A3. Nothing that fits · 2 min · guest
**Steps:**
1. Tell it `live music`.

**Expected:** "I don't know anywhere for live music here yet.", "I only show places I know are really there", the ones it does know, and **Know one?** with Send a tip.

### A4. The map · 3 min · guest
**Steps:**
1. On `/guide` tap **Show them on the map**.
2. Tap the glow.
3. Put your phone in flight mode, reload `/guide` in a new private window you have open there, and tap the map button.

**Expected:** 1: a pin for the one you can book, where its own page says it is, and a glow over the nearest town for the others. 2: the card under the map says which, "Somewhere near Senchi. I'll show you the exact spot once you can book it." 3: "The map didn't load", Try again, and the same places town by town.

### A5. An area with nothing yet · 2 min · guest
**Steps:**
1. As a sys-admin open an area with no places in **System → Scouts**. Put one place in it on the guide, open its area, then take it off.
2. Open that area's address again.

**Expected:** "I've only just started around …", a drawing of a road, and Senchi to Akosombo under **Where I've got further**.

## B. A place

### B1. One you can't book yet · 4 min · guest
**Steps:**
1. Open the place on the water that isn't on sale.

**Expected:** **Coming**, its title, its sentence with "You can't book it yet.", Tell me when. Found and Checked are ticked and Tried is next. Where says "Near …" a town and "I'll show you the exact spot once you can book it." No phone, name, price, map link or directions anywhere.

### B2. One you can · 3 min · guest
**Steps:**
1. Open the one on sale.
2. Tap **See days and book**, go back, and tap **Add it to a plan**.

**Expected:** 1: **Book it today**, and the same price as its own page. 2: its own page; then the planner with it in the day.

### B3. Send a tip · 2 min · guest
**Steps:**
1. Tap **Send a tip**.

**Expected:** WhatsApp opens a chat with our number and `TIP ` already written.

## C. Tell me when

### C1. A number · 3 min · guest
**Steps:**
1. On a place that is Coming tap **Tell me when**, then **Tell me when** again with nothing typed.
2. Type `024 123 45` and tap it.
3. Type your own number, and tap it without the tick, then with it.

**Expected:** 1: "Type your number first". 2: "That number is too short." 3: "Tick the box, so I know I may message you.", then "Done. I'll message you the day it opens." with your number.

### C2. With no signal · 4 min · guest
**Steps:**
1. Open a place that is Coming and wait five seconds. Turn on flight mode.
2. Tap **Tell me when**, fill it in and send it.
3. Turn flight mode off and open the page again.

**Expected:** 1: "No signal. This is the guide as I had it at" the time you opened it. 2: "No signal, so I've kept it on this phone". 3: as a sys-admin, the entry's card counts one more.

### C3. Told once · 75 min · sysadmin
**Steps:**
1. With your own number waiting on a place, in the day's hours, set **Guests book it as** on its entry to something published.
2. Wait an hour.

**Expected:** nothing in the first hour. Then one WhatsApp message with the place's name that opens its booking page, and never a second.

### C4. The wrong number · 3 min · guest
**Steps:**
1. Ask to be told with a number that isn't yours, then tap **Change the number** and send your own.

**Expected:** "Done." with the new number. As a sys-admin, the entry's card counts one person, not two: the first number is gone.

## D. System → Atlas

### D1. Words that give it away · 5 min · sysadmin
**Steps:**
1. On an entry's **On the guide** put in What happens, one at a time: a price, a phone number, a web address, the pin, `Turn left after the bridge`, and the name of whoever you ask for. Save each.

**Expected:** each is refused and says what to take out.

### D2. Publishing · 4 min · sysadmin
**Steps:**
1. Save good words and press **Put it on the guide**.
2. Change the title and save.

**Expected:** 1: it shows everything a guest will read and asks you to confirm; without two-step sign-in it is refused. 2: it asks again, since guests see it at once. The address stays the one it had.

### D3. A no takes it off · 3 min · sysadmin
**Steps:**
1. On an entry that is on the guide set **Their answer** to no, and save. Open its page.
2. Set it back.

**Expected:** 1: Page not found at once, and the card says **Hidden** and why, also when it is something guests can book elsewhere on the site. 2: it is back at the same address.

### D4. Wanted · 4 min · sysadmin
**Steps:**
1. Under **The guide** set how many to 2. From two numbers ask to be told of one place.
2. Open System → Atlas, and the same place on a scout's phone.

**Expected:** it is first on the Atlas page, "2 asked to be told in 60 days". On the phone of a scout on that area it is under **Guests are asking, and nobody has it yet**, "2 people asked"; one that is that scout's own is under **Guests are asking for these**. No number is shown anywhere.
