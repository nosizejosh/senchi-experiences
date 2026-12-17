# Senchi test plan: groups

Tests for planning together: sharing a plan, joining, votes, comments, suggestions, organisers (#99, D160, D161) and who's coming (#100, D176). Run them on staging with two phones. Report failures by number (B2, C5). Expected results were worked out by running the code (`scripts/group-check.mjs` and the production build, 16 Dec 2026), not by hand.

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

## F. Who's coming

The list of who's coming, each person's choices and their part of the price (#100, D176). Start a new plan for this section: repeat A1, A2 and B2, so Phone A is Ama, the organiser, Phone B is Kwame, a member who isn't an organiser, and the plan is for 6 with no stop kept for part of the group. Parts ("about GH₵…") show only when every stop on the day is priced; on a day with "Prices to confirm" they don't, and the steps that mention them are passed by checking that no part shows. Expected results were worked out by running the code (`scripts/group-check.mjs` and the production build, 16 Dec 2026).

### F1. I'm coming · 2 min · guest
**Steps:**
1. On Phone A open the group page. Under the pass, a card says **Are you coming?** Tap **I'm coming**.

**Expected:** the card goes. The chip reads **Who's coming · 1 of 6**. Tap it: the sheet lists "Ama (you)" with "about GH₵…" beside it when the day is priced, and "5 places nobody has named yet".

### F2. A friend puts themselves on · 2 min · guest
**Steps:**
1. On Phone B tap **Who's coming**, then **I'm coming**.

**Expected:** Kwame is on the list; the title says "Who's coming · 2 of 6". On Phone A, within 15 seconds and without reloading, the chip says **Who's coming · 2 of 6**. The pass still says 6 people: a name fills a place, it doesn't add one.

### F3. Adding someone without the link · 2 min · guest
**Steps:**
1. On Phone A, in **Who's coming**, type Kofi under **Add someone coming without the link** and tap **Add**.
2. Type a name with digits (Kofi 2) and tap **Add**.

**Expected:** after 1: "Who's coming · 3 of 6", Kofi on the list, "3 places nobody has named yet". After 2: "Give their first name (up to 30 letters)." and nobody is added.

### F4. Skipping a stop · 3 min · guest
**Steps:**
1. On Phone B, in **Who's coming**, tap **Choices** under Kwame and untick the cruise.
2. Close the sheet and look at the day.

**Expected:** under Kwame, "Skips Island cruise on the Volta". On the day, the cruise card says **5 of 6 going**; a per-person cruise's price falls by one person's price, and the dock's total by the same. In **Who's coming** (on a day priced in full), Kwame's "about GH₵…" is lower than Ama's by Ama's share of the cruise: the cruise's price ÷ 5, give or take a pesewa. Phone A sees it within 15 seconds.

### F5. Who may change whom · 2 min · guest
**Steps:**
1. On Phone B open **Who's coming**.
2. On Phone A open **Who's coming**.

**Expected:** Phone B shows **Choices** under Kwame only (not under Ama or Kofi, whom Ama added). Phone A, an organiser, shows **Choices** under everyone.

### F6. A note for the organisers · 3 min · guest
**Steps:**
1. On Phone B, under Kwame's **Choices**, type "Vegetarian" in **A note for the organisers** and tap **Save**.
2. Type "see www.example.com" and tap **Save**; then "call me on 024 412 3456" and tap **Save**.
3. In a private window that hasn't joined, open the plan's link and tap **Who's coming**.

**Expected:** after 1: "Vegetarian" shows in italics under Kwame on Phone B and on Phone A (an organiser). After 2: both times "Keep the note to 200 characters, with no links or phone numbers." and the note stays "Vegetarian". After 3: the names and "Skips …" show, but no notes, no **Choices** and no **Add**; it says "Join the plan to put yourself on the list."

### F7. The planner can't go below the list · 4 min · guest
**Steps:**
1. On Phone A tap **Change or book**.
2. Set the group to 2 people and tap **Save for the group**.
3. Set it to 3 people and tap **Save for the group**.

**Expected:** the planner says "3 people are on the list of who's coming, so the group can't be smaller. How many go on each stop follows their choices." After 2: "3 people are on the list, so the group can't be smaller than that. Take someone off the list first." and nothing is saved. After 3: back on the group page with "3 people"; the cruise says **2 of 3 going**; **Who's coming · 3 of 3** with no unnamed places.

### F8. One more name adds a place · 2 min · guest
**Steps:**
1. On Phone A add Yaw in **Who's coming**.

**Expected:** "Who's coming · 4 of 4"; the pass says 4 people; the total rises by what a fourth person adds (per-person stops by one person each); Phone B sees it within 15 seconds.

### F9. Taking someone off · 2 min · guest
**Steps:**
1. On Phone A tap **Choices** under Yaw, then **Take off the list**.
2. Tap **Take off**.

**Expected:** after 1: "Yaw comes off the list and the group becomes 3. The price follows." After 2: Yaw is gone, "Who's coming · 3 of 3", the pass says 3 people and the total is back to what it was in F7.

### F10. A stop nobody would go to · 3 min · guest
**Steps:**
1. On Phone A, untick the cruise under Ama's **Choices** (Kwame skips it from F4).
2. Untick the cruise under Kofi's **Choices**.

**Expected:** after 1: the cruise says **1 of 3 going**. After 2: "Someone has to go to Island cruise on the Volta, or ask the group whether to skip it." and Kofi still joins it (ticked again when the sheet refreshes); the cruise still says **1 of 3 going**.

### F11. Who reads a note · 2 min · guest
**Steps:**
1. On Phone A, under Ama's **Choices**, type "Driving" in **A note for the organisers** and tap **Save**.
2. On Phone B open **Who's coming**.

**Expected:** Phone B shows Kwame's own note, "Vegetarian", but no note under Ama.

### F12. Taking off the last person on a stop · 3 min · guest
**Steps:**
1. Carry on from F10 (Ama and Kwame skip the cruise, Kofi joins it, 3 of 3). On Phone A tap **Choices** under Kofi, then **Take off the list** and **Take off**.

**Expected:** Kofi is gone; **Who's coming** says "2 of 3" with "1 place nobody has named yet"; the pass still says 3 people and the cruise still says **1 of 3 going**: his place stays so the cruise isn't left empty.

### F13. Leaving takes you off the list · 2 min · guest
**Steps:**
1. On Phone B tap **Who's in**, **Leave this plan**, then **Leave**.

**Expected:** on Phone A within 15 seconds: Kwame is no longer in **Who's coming**, which says "1 of 2" (Ama, and the place F12 kept), and the pass says 2 people; the cruise says **1 of 2 going**.

### F14. A stop the planner kept for part of the group · 4 min · guest
**Steps:**
1. On a new plan for 6 (A1, A2), tap **Change or book**, set the cruise for 2 of the group in the planner and **Save for the group**.
2. On the group page tap **I'm coming**, then add Kofi.

**Expected:** after 1: the cruise says **2 of 6 going**. After 2: it still says **2 of 6 going**: names fill the cruise's places first and never add to it by themselves. **Change or book** still shows the cruise for 2.
