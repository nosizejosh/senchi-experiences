# Senchi test plan: groups

Tests for planning together: sharing a plan, joining, votes, comments, suggestions and organisers (#99, D160, D161). Run them on staging with two phones. Report failures by number (B2, C5). Expected results were worked out by running the code (`scripts/group-check.mjs` and the production build, 16 Dec 2026), not by hand.

## 0. Test data

### 0. Two phones and the switch · 5 min · sysadmin
**Steps:**
1. Use two phones (or two browsers, one in a private window): **Phone A** is the organiser, **Phone B** a friend.
2. On staging, SMS reaches only numbers on `NUXT_MESSAGES_ALLOWLIST`. Use an allowlisted number on Phone A. For Phone B use a number outside Ghana (for example +44 7700 900123), which joins without a code.
3. Leave `NUXT_GROUP_JOIN_CODE` unset (the code is on).

**Expected:** Phone A's number receives texts from the site; Phone B's number is not a Ghana number.

## A. Sharing a plan

### A1. Plan it together from the planner · 4 min · guest
**Steps:**
1. On Phone A open `/plan/lake-day-out`, pick a date a month ahead and 6 people.
2. Under the day, tap **Plan it together**.
3. Type a first name (Ama) and Phone A's number, tap **Next**.

**Expected:** a sheet asks for a 6-digit code and says it was texted to that number. A text arrives: "123456 is your code to plan a Lake day-out together. It works for 10 minutes." (with your code).

### A2. The code shares the plan · 3 min · guest
**Steps:**
1. Type the code from A1 and tap **Share the plan**.

**Expected:** you land on `/g/<12 letters and digits>`. The top says "You're in as Ama"; the pass says "Planning together · Ama organises", the plan's name, the date and "6 people"; the day shows each stop at its time, as in the planner; the dock shows the total (or "Prices to confirm") and **Change or book**.

### A3. A wrong or old code · 3 min · guest
**Steps:**
1. Repeat A1, type 000000 (or any wrong code) and tap **Share the plan**.
2. Wait 11 minutes after a code arrives and use it.

**Expected:** both times: "That code didn't work. Check the text, or ask for a new code." and nothing is shared. **Change the number, or send a new code** goes back to the first step.

### A4. Invite · 2 min · guest
**Steps:**
1. On the group page tap **Invite**.

**Expected:** the phone's share sheet opens (WhatsApp listed) with "Help plan <name>, <date>: see the day, vote and comment." and the group page's link. On a laptop: "Link copied".

## B. A friend joins

### B1. Reading without joining · 2 min · guest
**Steps:**
1. On Phone B open the link from A4.

**Expected:** the whole plan shows: the pass, the day with times and prices, "Who's in · 1", and a box **Join to vote and comment**. Nothing asks for an account. No phone number appears anywhere on the page.

### B2. Joining with a number outside Ghana · 3 min · guest
**Steps:**
1. Tap **Join**, type Kwame and Phone B's number, tap **Next**.

**Expected:** no code is asked for; the sheet closes and the top says "You're in as Kwame". "Who's in" now says 2. On Phone A, within 15 seconds and without reloading, "Who's in · 2".

### B3. A Ghana number the site can't text · 3 min · guest
**Steps:**
1. In a third browser, open the link, tap **Join**, use a Ghana mobile that is not on the allowlist.

**Expected:** "I couldn't send a code just now. Try again in a few minutes." and you don't join.

## C. Questions and votes

### C1. An organiser asks · 4 min · guest
**Steps:**
1. On Phone A tap the cruise on the day.
2. Tap **Ask the group about this**, choose **What time**, tick or type 10:00 and 14:00, tap **Ask the group**.

**Expected:** the sheet shows "The group is choosing: Island cruise on the Volta: what time?" with 10:00, 14:00 and "Either is fine". On the day, the cruise card has a coloured border and both times with their vote counts (0). The page says "1 question open".

### C2. This or that for the friend · 2 min · guest
**Steps:**
1. On Phone B, within 15 seconds, a bar says "1 quick question for you". Tap it.
2. Tap **14:00**.

**Expected:** one full-screen card "This or that · Island cruise on the Volta: what time?" with 10:00, 14:00 and **Either is fine**; after the tap: "Thanks, that's everything" and **See the whole day**. On the day, 14:00 shows Kwame's face and 1, marked **Leading** in the stop's sheet.

### C3. Changing a vote · 2 min · guest
**Steps:**
1. On Phone B tap the cruise, choose 10:00, tap **Vote**.

**Expected:** 10:00 shows 1 and 14:00 shows 0; the button then reads "Your vote is in".

### C4. A member can't ask or settle · 1 min · guest
**Steps:**
1. On Phone B open any stop with no question.

**Expected:** there is no **Ask the group about this** and no **Settle it for the group**; the sheet says the organisers decide.

### C5. Settling · 3 min · guest
**Steps:**
1. On Phone A tap the cruise; under **Settle it for the group** tap **14:00**.

**Expected:** the sheet closes; the cruise shows at 14:00 on the day with no question; "1 question open" goes. On Phone B, the cruise moves to 14:00 within 15 seconds; tapping it shows no vote.

### C6. Keep or skip, and skipping · 3 min · guest
**Steps:**
1. On Phone A ask **Keep it or skip it** about lunch. On Phone B answer **Skip Riverside lunch** in the cards.
2. On Phone A settle **Skip Riverside lunch**.

**Expected:** lunch leaves the day on both phones and the total drops by lunch's price.

## D. Comments and suggestions

### D1. Commenting · 2 min · guest
**Steps:**
1. On Phone B tap a stop, type "Vegetarian, please!" and **Send**.

**Expected:** the comment shows under "Kwame" in the sheet; on the day, the stop says "1 comment" and "Kwame: Vegetarian, please!". Phone A sees it within 15 seconds.

### D2. Taking a comment back · 2 min · guest
**Steps:**
1. On Phone B tap **Take it back** under your comment. Post another; on Phone A tap **Take it back** under it.

**Expected:** each goes from both phones. Phone B sees **Take it back** only under its own comments; Phone A under everyone's.

### D3. Suggesting and adding · 3 min · guest
**Steps:**
1. On Phone B tap **Suggest something** and pick anything listed.
2. On Phone A tap **Add it** on the dashed card "Kwame suggests …".

**Expected:** after 1: "I've passed on …". After 2: it joins the day as a stop, priced, and the dashed card goes. **Not now** instead removes the card and leaves the day as it was.

## E. Organisers, changing, leaving

### E1. Making another organiser · 2 min · guest
**Steps:**
1. On Phone A tap **Who's in**, then **Make organiser** beside Kwame.

**Expected:** Kwame is marked Organiser; on Phone B, **Change or book** appears in the dock and stops offer **Ask the group about this**.

### E2. Changing the plan in the planner · 4 min · guest
**Steps:**
1. On Phone A tap **Change or book**. Change the group size to 8 and move a stop.
2. Tap **Save for the group**.

**Expected:** the planner shows "You're changing the group's plan" and nothing is saved on the phone. After saving you're back on the group page with "8 people" and the stop's new time; Phone B sees both within 15 seconds.

### E3. Two organisers changing at once · 4 min · guest
**Steps:**
1. On both phones tap **Change or book**. On Phone B change something and **Save for the group**.
2. Then on Phone A change something else and **Save for the group**.

**Expected:** Phone A sees "Someone changed the group's plan while you were working on it. Open it again to see their changes." and Phone B's change stays.

### E4. Leaving · 2 min · guest
**Steps:**
1. On Phone B tap **Who's in**, **Leave this plan**, then **Leave**.

**Expected:** Phone B is back to "Join to vote and comment"; "Who's in" drops by one on both phones; Phone B's old comments now say "Guest".

### E5. Booking from the group · 5 min · guest
**Steps:**
1. On Phone A tap **Change or book**, then **Book** (or **Ask to book**) in the planner's dock.

**Expected:** the usual Book sheet for the group's plan, as in the guest booking plan, section A.

## F. A surprise: the organisers' side

A plan made a surprise for its guest of honour (#134, D180). Use the plan from A with Phone A as its organiser and Phone B as a member. **Phone C** is the guest of honour: a third phone or browser, with a number that is not in the plan.

### F1. Making it a surprise · 4 min · guest
**Steps:**
1. On Phone A, on the group page, tap **Make it a surprise**.
2. Type Kojo as the first name, "Keep Saturday free." as what their link says, "Something for the water" as what to wear. Leave the date and pick-up time ticked and **One stop at a time** chosen. Type Phone C's number.
3. Tap **Make it a surprise**.

**Expected:** the sheet's title becomes "A surprise for Kojo" and **Send Kojo their link** appears. Behind the sheet, the group page shows "A surprise for Kojo" with "Don't send this page to Kojo. Kojo gets a link of their own, and each stop opens 30 minutes before it starts."

### F2. What a member sees · 2 min · guest
**Steps:**
1. On Phone B open the group page.

**Expected:** "A surprise for Kojo" with the same line, but no settings button. The plan, votes and comments are as before.

### F3. The group's link without joining · 3 min · guest
**Steps:**
1. On Phone C open the group's own link (`/g/<code>`, as if someone forwarded it).

**Expected:** the pass says "A plan shared with you" with no date or group size; the box says **Join to see the plan** and "This plan is kept for the people planning it." No stops, prices, names, comments or total; no dock. A preview of the link in WhatsApp says "A plan shared with you. Join to see it."

### F4. The guest of honour can't join · 2 min · guest
**Steps:**
1. On Phone C tap **Join**, type Kojo and Phone C's number, and go on.

**Expected:** with a Ghana number, the sheet says a code was sent, but no text arrives; typing any code says "That code didn't work. Check the text, or ask for a new code." With a number outside Ghana, the same words at once. Nothing says the plan is a surprise.

### F5. A clue, and opening a stop early · 3 min · guest
**Steps:**
1. On Phone A tap a stop. Under **For Kojo**, type "Bring sunglasses" and tap **Save**.
2. Tap **Open it for Kojo now**.

**Expected:** after Save the clue stays in the box. After **Open it for Kojo now** the sheet says "Open for Kojo." (the guest of honour's page shows this stop on the day; see G3).

### F6. A number already in the plan · 2 min · guest
**Steps:**
1. On Phone A open the surprise settings, type Phone B's number as Kojo's number and tap **Save**.

**Expected:** "That number is already in this plan, so they can see it. Ask them to leave it first." Nothing else changes.

### F7. Booking a surprise · 6 min · guest
**Steps:**
1. On Phone A tap **Change or book**, then book and pay as in the guest booking plan, section A.
2. Open the booking page from the link you're given.

**Expected:** under the pass: "A surprise: keep this page, its messages and its calendar entry to yourself. The partners know not to contact the person it's for, and it has no link to share with them." There is no **Plan it with your group**, and **Add to my calendar** gives a file with no link in it. On the back office's booking page a red "A surprise" box says the same to staff. In the back office, the partner's Home and Trips show the stop with "It's a SURPRISE: don't contact the person it's for. Reply only through us." (and the partner's text and email start with it). Kojo's name appears nowhere on the partner's side.

### F8. Turning it off · 2 min · guest
**Steps:**
1. On Phone A open the surprise settings and tap **Not a surprise any more**.
2. On Phone C reload the guest of honour's link and the group's link.

**Expected:** the guest of honour's link says the page isn't there any more. The group's link shows the plan to anyone again, and Phone C's number can now join. The booking from F7 no longer says it's a surprise, on its page or the partner's.

### F9. Made a surprise after booking · 4 min · guest
**Steps:**
1. Share a new plan, book and pay it from the group as in F7, before making it a surprise.
2. Then on Phone A tap **Make it a surprise** and save as in F1.

**Expected:** from then on the booking page and the partner's Home and Trips say it's a surprise, as in F7, and **Plan it with your group** is gone from the booking page.

## G. A surprise: the guest of honour's link

Phone C opens the link from **Send Kojo their link** (F1), `/s/<code>`.

### G1. Before the day · 3 min · guest
**Steps:**
1. On Phone C open the link a day or more before the trip.

**Expected:** a card: "Kojo, your friends have planned something", "Keep Saturday free.", "Wear: Something for the water", the date and pick-up time, and a countdown in days, hours and minutes. Under it: "That's all for now. Come back on the day: the plan opens one part at a time." No stops, prices or names, and nothing about how many stops there are.

### G2. Hiding the date and pick-up · 2 min · guest
**Steps:**
1. On Phone A untick **The date** and **The pick-up time** in the surprise settings and **Save**.
2. Reload Phone C.

**Expected:** the teaser and what to wear only: no date, pick-up time or countdown.

### G3. On the day, one stop at a time · 5 min · guest
**Steps:**
1. Use a plan whose date is today (share a new one from the planner with today's date, make it a surprise as in F1).
2. Open the guest of honour's link at different times of the day.

**Expected:** "Your day · N of M open". A stop shows its time, name and place from 30 minutes before it starts; before that it says "Sealed until HH:MM" (30 minutes before its time) with its clue. A stop opened early (F5) shows at once. The page updates by itself within a minute while it's open.

### G4. All at once · 3 min · guest
**Steps:**
1. On Phone A choose **All at once** in the surprise settings with a time a few minutes from now, and **Save**.
2. Watch Phone C.

**Expected:** every stop says "Sealed until" that time; at the time (within a minute) all of them open. With no time set they say "Sealed for now" until an organiser taps **Open it all now**.
