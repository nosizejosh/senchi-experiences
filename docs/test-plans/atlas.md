# Senchi test plan: atlas

Tests for the atlas: every experience we know of, how far each has come, and what an area lacks (#1109, D453 to D455; #1318, D486). Expected results were worked out by running the production build (`scripts/atlas-check.mjs`, 28 Dec 2026). Run them on staging, as a sys-admin with two-step sign-in. Report failures by number (A2, B1).

## 0. Test data

### 0. Two areas and a scout · 5 min · sysadmin
**Steps:**
1. **System → Scouts** lists **Senchi to Akosombo**, open. If it doesn't, open it: pin `6.25, 0.075`, 8 km.
2. Open another, `Atlas test`: pin `6.45, 0.21`, 3 km. Nothing is there, so its numbers are only yours.
3. Put a scout of your own on `Atlas test` (Scouts test plan, 0).

## A. The grid and the list

### A1. An empty area · 2 min · sysadmin
**Steps:**
1. Open **System → Atlas**.

**Expected:** a row for each of the nine kinds, from **On the water** to **Places to stay**, and a column for each open area. Under `Atlas test` every cell reads "0 located · 0 bookable" and "3 more to find", and is coloured.

### A2. Add one from a name · 3 min · sysadmin
**Steps:**
1. Tap **Add an experience** and then **Add** with nothing typed.
2. Name `Test Loom House`, kind **Craft**, where we heard of it `A driver`, and under **Or roughly where** choose `Atlas test`. Tap **Add**.

**Expected:** 1: "Give it a name." 2: "Test Loom House is in the atlas". Its line says **Heard of** and "Needs a pin and a contact.". Craft under `Atlas test` now also says "1 heard of", still with 0 located.

### A3. A cell opens what is in it · 2 min · sysadmin
**Steps:**
1. Tap Craft under `Atlas test`. Copy the address into a new tab. Then tap **Clear**.

**Expected:** the list shows Test Loom House alone, and so does the new tab. Clear shows everything again.

### A4. What is on sale already · 3 min · sysadmin
**Steps:**
1. Under **On sale, and not in the atlas**, choose what one of them is and tap **Add**.

**Expected:** "… is in the atlas". It leaves that list, and is **Bookable** in the one above, with "Guests can book it."

## B. One experience

### B1. From heard of to tried · 6 min · sysadmin
**Steps:**
1. Open Test Loom House. Type the pin `6.45, 0.21` and save.
2. Tap **Add a contact**: `Abena`, `024 123 4567`. Save.
3. Set **Checked with them on** to today and save. Then **Tried in person on** today with **Try it again**, and save. Then change it to **Good to sell** and save.

**Expected:** 1: still **Heard of**, "Needs a contact." 2: **Located**, "Needs a visit and its pack, or the day you checked it." 3: **Verified**, "Needs somebody to try it."; then still Verified, "Tried once. Needs trying again."; then **Tried**, "Needs a listing guests can book." On the grid, Craft under `Atlas test` says "1 located" and "2 more to find".

### B2. What can't be saved · 3 min · sysadmin
**Steps:**
1. On the same page type `Senchi` as the pin and save. Tap **Undo**.
2. Set **Tried in person on** and leave the verdict at **Not tried**. Save, then **Undo**.
3. Add a price called `Adult` with `cheap` as the price, and save. Then **Undo**.

**Expected:** 1: "Paste a pin as two numbers, like 6.20361, 0.08912." 2: "Give the day you tried it and what you thought." 3: "Write the price for Adult as a number, like 150 or 150.50." Undo puts back what is saved each time.

### B3. On sale, and off · 4 min · sysadmin
**Steps:**
1. Under **Guests book it as** choose a product that is on sale and in no other entry. Save.
2. Turn on **None of it is for sale** and save. Tap **Undo**.
3. Set **Guests book it as** to **Nothing yet** and save.

**Expected:** 1: **Bookable**, "Guests can book it." 2: "It is tied to something guests can book. Take that off first." 3: **Tried** again.

### B4. Not for sale · 2 min · sysadmin
**Steps:**
1. Turn on **None of it is for sale** and save. Look at the grid. Turn it off again and save.

**Expected:** it says "Not for sale." and "Not counted in its area", and Craft under `Atlas test` is back to 0 located. Turned off, it is 1 again.

### B5. A scout's prospect · 5 min · sysadmin
**Steps:**
1. As the scout, in `Atlas test`, add a prospect `Test Pottery`, kind Craft, with a contact.
2. As yourself, open it in the atlas. Change its name to `Test Clay House` and save. Look at the scout's phone.
3. Empty the name and save.

**Expected:** 1: it is in the atlas at once, **Located**, with the scout's name under **Who told us**. 2: the atlas says Test Clay House, and the scout's phone still says Test Pottery. 3: Test Pottery is back.

### B6. A place to stay · 4 min · sysadmin
**Steps:**
1. As the scout, in `Atlas test`, add a prospect `Test Guest House`, tap **Places to stay**, with a contact.
2. As yourself, open **System → Atlas** and look at the grid, then open the entry.

**Expected:** 1: the choice has a bed drawn on it, and the scout can save. 2: the row **Places to stay** under `Atlas test` says "1 located · 0 bookable" and "2 more to find". The entry says it is **Places to stay** and **Located**.

## C. Contacts and the same thing twice

### C1. A look is written down · 3 min · sysadmin
**Steps:**
1. Open Test Loom House. Look for the phone number, then tap **Show contact**.
2. In **System → Activity**, filter by who looked.
3. In **System → Scouts**, find Test Pottery and tap **Show contact**.

**Expected:** 1: no number until you tap; then the name and +233241234567. 2: "Atlas contact opened", with your name and the time. 3: the scout's contact opens there, and Activity has "Prospect's contact opened".

### C2. Merged by itself · 4 min · sysadmin
**Steps:**
1. Tap **Add an experience**: `test loom-house`, Craft, pin `6.4503, 0.21`, phone `024 123 4567`.
2. Open Test Loom House, and tap **Separate** beside the second report.
3. Add the same thing again.

**Expected:** 1: "We had it already, so the two are one entry now". 2: "Kept as two", and each is in the list. 3: it is merged again with one of them, since this is a third report.

### C3. Asked, not merged · 3 min · sysadmin
**Steps:**
1. Add `Test Loom Houses`, Craft, pin `6.4504, 0.21`, with no phone.
2. Under **The same thing twice?** tap **Two** for each pair with that name. Reload.

**Expected:** 1: it has an entry of its own, and is listed with Test Loom House, "Names alike". 2: those pairs are gone and stay gone.

## D. The kinds, the download, the settings

### D1. A new kind · 4 min · sysadmin
**Steps:**
1. Under **Kinds** add `Wellness`. Reload the scout's phone and tap **Add a prospect**.
2. Tap **Retire** beside Wellness, and reload the phone.

**Expected:** 1: Wellness is a row on the grid and a choice on the phone. 2: both are gone; the list of kinds shows it as Retired, with **Bring back**.

### D2. The download · 3 min · sysadmin
**Steps:**
1. Choose `Atlas test` as the area. Tap **Download**, type `Testing`, and tap **Download**.
2. In **System → Activity** look for it.

**Expected:** 1: a file named Atlas and today's day, with a line for each entry shown and their contacts. Without two-step sign-in: "Two-step sign-in required". 2: "Atlas downloaded", with your name, how many and "Testing".

### D3. Tidy up · 2 min · sysadmin
**Steps:**
1. In **System → Scouts** close `Atlas test`.

**Expected:** its column leaves the grid. Its entries are still in the list, and under **In no open area**.
