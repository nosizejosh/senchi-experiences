# Senchi test plan: starter places

Open data brought in for scouts to check, and what they prove (#1306). On staging or the production build. B needs a phone, out of doors.

## 0. Test data

- A sys-admin with two-step sign-in.
- A scout on an open area **where you can walk about** (System → Scouts), signed in on their phone at `/scout/82brands`.

## A. System → Starter places

### A1. Bring them in · 8 min · sysadmin
**Steps:**
1. Open **System → Starter places** and tap **Bring in the starter places**.
2. Leave the page, come back after five minutes, and tap the button again.

**Expected:** 1: "They are coming in. It takes about five minutes; you can leave this page.", then "Coming in:" with a number that grows. 2: "Last brought in on" and today, with a number; the button says **Bring in what changed since**. **How far we are** has numbers against every kind. A second go changes little.

### A2. Without two-step sign-in · 1 min · sysadmin
**Steps:**
1. With a sys-admin who has no two-step sign-in, tap the button.

**Expected:** "Two-step sign-in required", and nothing comes in.

### A3. Drop some · 2 min · sysadmin
**Steps:**
1. Beside **On the road** tap **Drop**, choose one region, and tap **Drop them**.

**Expected:** "… dropped.", and the number beside it falls by as many.

### A4. One of ours · 3 min · sysadmin
**Steps:**
1. After B2, find the place under **Our places**. Tap **Change**, write another name and save. Then tap **Take off**, and **Put back**.

**Expected:** each says so at the top. Taken off, its name has a line through it, and within a minute a guest can't find it (C1).

### A5. Finish · 2 min · sysadmin
**Steps:**
1. **On a test copy only.** Tap **Delete all the starter places**, write why, and delete.

**Expected:** "The open data is deleted. What scouts proved is all there is now." The counts are gone, and **Our places** is as it was. The scout's phone has nothing under **To check**.

## B. On the scout's phone

### B1. The list · 3 min · guest
**Steps:**
1. As the scout, open the page and tap **Places to check**. Tap **Nearest to me first**. Choose **Places to stay** in the list box.

**Expected:** the places in your area, each with what it is; then the nearest first with "about … m" or "km"; then only hotels, guest houses and resorts.

### B2. Put one on our map, with no signal · 5 min · guest
**Steps:**
1. Turn on flight mode, with location on. Open a place you are standing at, tap **It's here: put it on our map** (or **It's here: only put it on our map**), write its name, tap **I'm standing here** and **Save**.
2. Tap **On our map**. Turn flight mode off.

**Expected:** 1: under the name's empty box, "The list calls it …"; you write it yourself, and the pin can only come from the phone. Back on the list, the place is gone from **To check**. 2: it is there with "waiting to send", then "checked today".

### B3. Far from it · 2 min · guest
**Steps:**
1. Open a place more than 500 metres away, tap **It's here…** and **I'm standing here**.

**Expected:** "You are about … from where the list has it. Is this the same place? …". It can still be saved. Tap Back instead.

### B4. One that could sell with us · 3 min · guest
**Steps:**
1. Open a hotel or a sight you are at, and tap **It's here, and could sell with us**. Fill the form and save.

**Expected:** Add a prospect, with an empty name and "The list calls it …" under it. Saved, it is one of your prospects, and it is gone from **Places to check**.

### B5. It isn't there · 1 min · guest
**Steps:**
1. Open a place that is gone, tap **It isn't there**, and say yes.

**Expected:** "It's off the list.", and it doesn't come back after A1 is done again.

### B6. One no list has · 2 min · guest
**Steps:**
1. Tap **Add a place that's missing**. Tap **Save** at once. Then fill it in and save. Do the same again, at the same spot with the same name.

**Expected:** "Write its name, as the people there say it."; then it is under **On our map**; then "We already have … on our map, right there."

### B7. Check one again · 2 min · guest
**Steps:**
1. Under **On our map** tap one, change its name, tap **I'm standing here** and save.

**Expected:** the new name, "checked today". System shows it with your name.

### B8. A hotel, as a prospect · 3 min · guest
**Steps:**
1. Under **Places to check**, open a hotel, guest house or resort you are at, and tap **It's here, and could sell with us**.
2. Write its name, tap **I'm standing here** and **Save**.

**Expected:** 1: **Places to stay** is chosen already, and you can tap another. 2: it is one of your prospects, under **Places to stay**, and it is gone from **Places to check**.

## C. Guests

### C1. Start from one · 2 min · guest
**Steps:**
1. In a new private window open the home page, tap **Where are you starting from?** and type the name from B2. Tap it. Then type the name of a place nobody has proved.

**Expected:** the chip says "From" and the name, and the times change. The unproved one isn't found.

### C2. Go to one · 4 min · guest
**Steps:**
1. In a new private window open **Stays**, tap the place and nights, then **Somewhere else**. Type the name from B2, tap it, and tap **Show stays**.
2. Tap the place again and choose **Anywhere on the Volta**. On the home page write "A quiet weekend near" and the first letters of the name in the Tell me box. Tap the place offered, then send.
3. Tap an occasion and look at the page's address.

**Expected:** 1: the box says the place, and stays are listed with "about … from" it (or "I have nowhere within 2 h of" it, with the nearest). 2: the first chip is "Near" and the place, and the answer says it too. 3: the address has your words without the place.

### C3. A name that could be anywhere · 2 min · guest
**Steps:**
1. In a new private window write "two nights near the market" in the Tell me box and send.

**Expected:** the first chip is **Where?**. I don't pick a market for you.

## D. Trip days

### D1. A hospital a scout stood at · 3 min · sysadmin
**Steps:**
1. Prove a hospital as in B2. Open **Trip days → Runbooks**, tap **Change it** on the emergency numbers and choose it under **Add one a scout has stood at**.

**Expected:** a hospital with its name and place filled in, no number and no day rung.
