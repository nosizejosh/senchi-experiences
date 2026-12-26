# Senchi test plan: People around

Tests for guests meeting guests on a trip (#935, #982, D384, D387, D409, D410). Expected results were worked out by running the code: `tests/unit/around/`, `scripts/around-check.mjs` and `scripts/around-flow-check.mjs` against the production build (26 Dec 2026). Run them on staging: the live site keeps it off. B to E need the pages of two booked trips, so two phones, or a phone and a private window. Report failures by number (B2, C3).

## 0. Test data

### 0. Two trips and the switch · 8 min · sysadmin
**Steps:**
1. In **System → Planner**, **People around**, choose **On** and set **Others can see a guest from** to 14 days, with a reason. Put it back to 3 at the end.
2. Book two trips on the same Saturday or Sunday in the next 14 days, with two different phone numbers: `/plan/lake-day-out`, 1 person, with **Guided gorge walk** (it runs only at weekends), and pay each with Paystack's test card. Use `Esi Test` for one and `Dela Test` for the other.
3. In **System → Bookings** open each and tap **Partner said yes**: the walk is on request, and a trip isn't booked until then.
4. Keep both booking pages' links. Testers get them from you.

## A. The switches

### A1. Off is nowhere · 2 min · sysadmin
**Steps:**
1. Choose **Off** with a reason, then open Esi's booking page, **Group**. Then open `/around/` with her booking's code and token.
2. Choose **On** again.

**Expected:** 1: no **People around** on the booking. The page says "People around is off for now. Your trip and your plans are just as they were. Nobody can see you." 2: it is back under **Group** within 15 seconds.

### A2. A host says no · 2 min · backoffice
**Steps:**
1. As the host, **Settings → Booking rules**, **People around**: choose **No** with a reason. Open Esi's booking, **Group**. Choose **Yes** again.

**Expected:** with **No**, nothing of it on the booking; with **Yes**, it is back.

### A3. Fewer than three · 1 min · sysadmin
**Steps:**
1. In **System → Planner**, **People around**, try to set **A number shows from this many people** to 2.

**Expected:** it can't be saved: 3 is the fewest.

## B. Turning it on

### B1. What others would see · 2 min · guest
**Steps:**
1. On Esi's booking page tap **Group**, then **People around**.

**Expected:** "Meet people on your trip" and a card with **Esi**, "Here for: lake day-out", the trip's days and "somewhere in the Eastern Region". No surname, no town, no place to stay. Below it, "I'll message you on the number or email you booked with, when someone asks for a seat at your table and when you get a yes."

### B2. Not without picking · 1 min · guest
**Steps:**
1. Tap **Turn it on for this trip** with nothing picked. Then pick **Early hike**, **Dinner out** and **Lake day**.

**Expected:** "Pick at least one thing you're up for." With three picked, the others can't be tapped.

### B3. A name is a name · 1 min · guest
**Steps:**
1. Change the first name to `Esi 0245550199`, turn it on and say yes.

**Expected:** "Give a first name, letters only.", and it isn't on.

### B4. 18 or over · 2 min · guest
**Steps:**
1. Put `Esi` back, tap **Turn it on for this trip**, then **Not for me**. Reload the page.
2. Pick **Early hike** again, turn it on and tap **Yes, turn it on**.

**Expected:** 1: still off. 2: "What are you up for?" with five bubbles, **Early hike** chosen, and "You can be seen until" the trip's last day. No bubble has a number, and nobody's name is on the page.

## C. A table

### C1. Open one · 2 min · guest
**Steps:**
1. As Esi tap **Open a table**, choose the gorge walk, 1 seat, **Open it**.

**Expected:** only things booked with a partner at a set time are offered, and it suggests **Early hike**. Then "Your table" with the walk, its day and time and "1 of 1 seats left".

### C2. Ask · 2 min · guest
**Steps:**
1. On Dela's booking turn it on with **Early hike**. Tap the **Early hike** bubble, then **Ask to join**.

**Expected:** the bubble says "1 table". The table has the day "in the morning", "Early hike. Started by Esi", "1 of 1 seats left" and "About GH₵240 a person". It doesn't say Guided gorge walk, the partner, the time or where to meet. After asking: "Esi hasn't answered yet. If they say yes, you'll see exactly what it is, when and where to meet."

### C3. Say yes · 2 min · guest
**Steps:**
1. Open Esi's booking, **Group**, and tap **Someone wants to join your table**. Tap **Yes**.
2. Look at Dela's page.

**Expected:** 1: "Dela, here for: lake day-out" with her days, with "If you say yes, they see what it is, when, with whom and where to meet.", then "Dela is joining you." 2: within 20 seconds the table turns into **Guided gorge walk** with its time, partner and "GH₵235 a person", and "Esi said yes. Meet at Atimpoku, by the bridge." with a map and **Book your place** with the walk's time.

### C4. Book your own · 2 min · guest
**Steps:**
1. On Dela's page tap **Book your place**.

**Expected:** the planner opens on the walk's day with **Guided gorge walk** on it, for 1 person. Nothing of Esi is on that page.

### C5. Not this time · 2 min · guest
**Steps:**
1. As Esi close the table and open it again. As Dela tap **Clear this**, then ask at the new one. As Esi tap **Not this time**.

**Expected:** after closing, Dela reads "Guided gorge walk: the table you were joining has closed. If you booked your own place, it still stands." After the no: "Early hike: not this time. There may be other tables." **Clear this** takes the line away, and Esi's table isn't offered to her again, even if Esi closes it and opens another.

### C6. Change what you're up for · 1 min · guest
**Steps:**
1. As Dela tap **Change**, add **Live music**, **Save**.

**Expected:** "You're up for: Early hike, Live music." She stays on, and her asks stand.

## D. It ends

### D1. Turn it off · 1 min · guest
**Steps:**
1. As Esi tap **Turn off**. Look at Dela's page, left open.

**Expected:** Esi's page is back to "Meet people on your trip". Within 20 seconds Esi's table is gone from Dela's.

### D2. A cancelled trip · 2 min · sysadmin
**Steps:**
1. Turn it on again as Esi and open a table. Cancel Esi's booking in System → Bookings. Look at Dela's page and at Esi's.

**Expected:** the table is gone from Dela's. Esi's says "People around isn't on this trip. Nobody can see you."

### D3. Never on a funeral · 2 min · sysadmin
**Steps:**
1. Book and pay a **Funeral weekend** and open its booking page, **Group**.

**Expected:** no **People around**.

## E. The chat after a yes (#982)

Esi and Dela again, with a table of Esi's and a yes to Dela, as in C1 to C3 (turn both on again first). Do these in order: E5 ends it.

### E1. Say hello · 2 min · guest
**Steps:**
1. On Dela's page tap **Write to Esi**. Send "Hi! First time up there?"
2. Open Esi's booking, **Group**, and tap the People around card. Tap **Write to Dela** and answer.

**Expected:** 1: Esi's name with her days, the walk with its day and time, and "This chat stays here and closes when the table does, or either of your trips ends." The message shows on the right, and the box is empty. 2: the card says "1 new message in People around". The answer is on Dela's screen within 10 seconds, with no reload.

### E2. No numbers · 2 min · guest
**Steps:**
1. As Dela send each of these: "Call me on 024 555 0199", "zero two four five five five zero one nine nine", "dela at gmail dot com", "wa.me/233245550199", "See you at 07:30, there are 4 of us".

**Expected:** in the first two "[number left out]", then "[email left out]" and "[link left out]", each with "I left … out of that message. Numbers, emails and links stay out of this chat." The last goes as it is. Esi sees the same.

### E3. No signal · 2 min · guest
**Steps:**
1. As Dela turn on aeroplane mode, write "On my way" and send it. Turn the signal back on and send again.

**Expected:** "That didn't reach me. Check your signal and try again.", with the words still in the box. Then it goes, once.

### E4. Someone else's chat · 1 min · guest
**Steps:**
1. Copy the address of Dela's chat and change the last letter or number.

**Expected:** a page that says it wasn't found.

### E5. Report · 3 min · guest
**Steps:**
1. As Dela tap **Report** under one of Esi's messages. Tap **Report and block** with nothing chosen, then choose **They asked for money** and tap it again.
2. Look at Esi's page, and at the chat on her phone.

**Expected:** 1: "Choose what happened, or just block." Then "Esi can't see you or write to you. A person here reads this chat next. Esi is hidden from everyone until they have." The box is gone; what was said is still there. 2: Esi's page says "People around is paused for you, and nobody can see you, while a person here looks at something." It doesn't say that she was reported. Her chat is closed.

## F. The reports (#982)

### F1. Read it · 4 min · sysadmin
**Steps:**
1. After E5 open **System → People around**. Tap **Read the chat**. Choose **Let others see them again**, write "Nothing in it" and save.
2. Look at Esi's page and at Dela's.

**Expected:** 1: "They asked for money", about Esi, from Dela, with both booking codes and none of what they wrote. Opened, the chat has the reported message marked, and no phone number anywhere. It moves to **Read**. System → Audit Log has `around.report_read` and `around.report_settled`, with no names. 2: Esi has People around back. Dela doesn't see her table, and her chat still says Esi can't see her.

### F2. Kept off · 4 min · sysadmin
**Steps:**
1. As Esi open her closed chat with Dela and tap **Report**, then **Something else**. In **System → People around** choose **Keep them off People around**. Look at Dela's page.
2. Open it again under **Read** and let others see her again.

**Expected:** 1: "A person here has taken you off People around, and nobody can see you." with a way to ask a person. 2: her page is back.

### F3. The live site's second lock · 1 min · sysadmin
**Steps:**
1. In **System → Planner**, **People around**, read **The lawyer has said yes**.

**Expected:** "Not yet". It says the live site stays off until then, and that the test site doesn't wait for it.

### F4. The two messages · 5 min · sysadmin
**Steps:**
1. With Esi's and Dela's numbers on the staging allowlist, open a table as Esi, ask as Dela, and say yes as Esi.

**Expected:** Esi gets "Someone would like a seat at your table", Dela gets "You have a seat at a table": by text, or WhatsApp once it is on and Meta has approved `around_news`. Neither has a name, a place or a time. The link opens People around.
