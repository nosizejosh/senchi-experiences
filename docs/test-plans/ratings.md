# Senchi test plan: ratings

Where guests' ratings show beyond the product's own page (#774, D464): the stays list, the planner's ideas, a partner's page and the public API. Giving a rating and reading the words are in the guest booking plan, section L. Expected results were worked out by running `scripts/ratings-check.mjs` against the production build (28 Dec 2026). Report failures by number (A2).

## 0. Test data

### 0. A walk three guests have rated · 5 min · sysadmin
**Steps:** Do the guest booking plan's L1 to L7 first: **Guided gorge walk** then has 4.3 from 3 ratings, with **Ratings a product needs before guests see them** at 3. "Its partner" below is the partner named on the walk's page.

## A. Where a rating shows

### A1. The planner's ideas · 3 min · guest
**Steps:** Open `/plan/lake-day-out/ideas`. Skip until the walk is on top, then tap **Tell me more**. Then show the ideas as a list.

**Expected:** Beside the partner's name: a yellow star, "4.3 (3)", on the card's front, its back and in the list. An idea nobody has rated has no star and no words about it. On the home page, under **Near you**, the walk's card has the star too.

### A2. The partner's page · 3 min · guest
**Steps:** On the walk's page tap the partner's name.

**Expected:** Under its name: "4.3 out of 5, from 3 ratings of what they run. Only someone who booked it and went can rate it." The walk's line has the star and "4.3 (3)"; products too few have rated have none, and don't count in the partner's.

### A3. A stay · 15 min · sysadmin
**Steps:** Book F2 three times, for the next three nights, one night each, and pay with the test card. The day after the third, rate them 5, 5 and 4. Open the home page's **Stays** for the weekend after.

**Expected:** F2's card has the star and "4.7 (3)" beside who runs it. The stays are in the same order as before.

### A4. Too few again · 3 min · sysadmin
**Steps:** System → Bookings → **Ratings from guests**: set the number needed to 4. Open the ideas and the partner's page.

**Expected:** No stars on either, at once. Set it back to 3 and they return.

### A5. The public API · 2 min · guest
**Steps:** Open `/api/v1/experiences/test-gorge-walk`, then `/api/v1/openapi.json`.

**Expected:** `"rating":{"average":4.3,"count":3}` and no guest's words. The version in `/api/v1/openapi.json` is 1.7.0 or later.

### A6. With a screen reader · 3 min · guest
**Steps:** On the partner's page, read the walk's line.

**Expected:** "4.3 out of 5, from 3 guests who went", once.

## B. The Google step

Set up for B and C: two-step sign-in on, and a test booking whose trip was yesterday with two stops (section 0's way). Put everything back at the end (C7).

### B1. Off, it isn't there · 3 min · sysadmin
**Steps:**
1. Rate both stops 5 on the booking page.

**Expected:** "Thank you, I've got it." and nothing about Google.

### B2. The link · 5 min · sysadmin
**Steps:**
1. In Senchi Retreat's **Settings → Booking rules → Your Google review link**, type `https://example.com/review`, a reason, and press **Save the link**.
2. Do it again with `https://g.page/r/TestOnly/review`.

**Expected:** The card says 82Brands has it switched off for every host. The first is refused: "That isn't a Google review link." The second is saved.

### B3. After a good rating · 5 min · sysadmin
**Steps:**
1. In **System → Bookings → Answering ratings, and Google reviews**, set the Google choice to **On** and press **Review and save**. Read the note, give a reason and save.
2. Reload the booking page. Then change one stop to 3 stars and save.

**Expected:** The note says Google doesn't allow asking only happy guests, and to set the stars to 1. With two fives the page has **One more step, if you like** and **Review Senchi Retreat on Google**, which opens a new tab. With a 3 the step is gone.

### B4. For everyone who rates · 3 min · sysadmin
**Steps:**
1. Set the stars to 1 and save. Reload the booking page, whose stops have 5 and 3.

**Expected:** The step is back. On a booking nobody has rated it isn't there.

## C. Answering what guests write

### C1. A draft at once · 5 min · sysadmin
**Steps:**
1. In the same settings set **Draft a reply to what guests write** to **On** and save.
2. As the guest, add `The captain was kind` to one stop and `Bring better shoes` to the other, and save. Wait half a minute and open **System → Approvals**.

**Expected:** One item, **Answer** and the booking's code with both stops and their stars, marked **A message to a guest**. Both sentences are quoted. **Answer by** is 48 hours after the guest saved. The draft starts "Hello [guest]," and names both stops. The guest's name is nowhere.

### C2. A gap left in · 2 min · sysadmin
**Steps:**
1. Press **Change**, add `I'll ring on [day].` and press **Change it**. Take it out and press it again.

**Expected:** Refused: "[day] is still in it. Put the words there, or take it out." The second is kept.

### C3. Approve, copy, say you sent it · 5 min · sysadmin
**Steps:**
1. Press **Approve**, then **Open the ratings**. Press **Copy the answer** and paste it in a blank note. Press **I sent it**.

**Expected:** After the yes the rating says the answer is approved and nobody has sent it. What you paste has the guest's first name and your own name. After **I sent it** it says **Answered**, when, and your name. The guest got no message from the site.

### C4. They write again · 4 min · sysadmin
**Steps:**
1. On another booking write a few words, wait for the draft, then change the words before anyone answers. Wait half a minute.

**Expected:** The inbox has one item for that booking, quoting the new words. The old one is under **Answered** as **Nothing left to do** within ten minutes.

### C5. No answer goes · 3 min · sysadmin
**Steps:**
1. Decline that one with `We spoke on the phone`. Open the host's **Catalogue → Ratings**. Press **Answer them after all**.

**Expected:** Under the words: "No answer goes to them: We spoke on the phone". After the button it waits for a yes again.

### C6. Late · 5 min · sysadmin
**Steps:**
1. In **System → Rules → R29** set the hours to 1 and save. Once an hour has gone since a guest wrote, wait until ten past the next hour (the number is read at 7 minutes past). Open **System → Control room** and **Approvals**. Decline or answer the item, then refresh the control room.

**Expected:** R29 is red, with how many hours the longest has waited and a button that says how many guests wait. The inbox says **It is late**. Once answered, R29 isn't red for it any more.

### C7. Put it back · 3 min · sysadmin
**Steps:**
1. Set R29 back to 48 hours, both choices to **Off** and the stars to 4, and empty the Google link.

**Expected:** The booking page has no Google step. What still waited leaves the inbox within ten minutes.

### C8. Taken back after a yes · 3 min · sysadmin
**Steps:**
1. Before C7: approve an answer, open the ratings and press **Don't send this one**. Open **Approvals**.

**Expected:** It waits there again, in the words you approved, with **Change** and **Decline**. The guest still counts as waiting.

### C9. Only the stars change · 4 min · sysadmin
**Steps:**
1. Before C7: as the guest, write `Loved it` with 5 stars and save. When the draft is there, change only the stars to 1 and save. Wait half a minute.

**Expected:** The inbox has a new draft that starts with being sorry about that stop. The first one is gone. System → Corrective actions has a record for the 1 star.

### C10. The desk chosen, and off · 4 min · sysadmin
**Steps:**
1. In **Answering ratings, and Google reviews** set **Who writes the first draft** to **The Growth desk (AI), from what they wrote**, with a reason, and save. Leave the Growth desk off in **System → AI desks**.
2. As a guest of another trip, give a stop 2 stars with `The fish was cold`, and save. Wait half a minute and open **System → Approvals**.
3. Look at the Growth desk's card in **System → AI desks**.

**Expected:** 2: the draft says "I'm sorry about" and the stop, in our own words, and is from **The app**. 3: no task about it is waiting.

### C11. The desk writes · 6 min · sysadmin
**Steps:**
1. Once the Growth desk's tests have passed and it is on, with the setting as in C10: as a guest give a stop 2 stars with `We waited an hour and the fish was cold. I want my money back.`, and save. Wait a minute and open **System → Approvals**.
2. Change a few words, approve, and copy it.
3. Change only the stars of C10's rating and save. Wait a minute.
4. Put the setting back to **Our own words, by the stars**.

**Expected:** 1: the draft is from **The growth desk**. It is sorry about the wait or the fish, says it read what they ask for, and asks for a good time to talk. It says nothing of money, promises nothing and names nobody. 2: what you copy starts "Hello" and their first name, and ends with your name. 3: a new draft for C10's.
