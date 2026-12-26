# Senchi test plan: Go hunts

Tests for a hunt between one group's teams (#934, D383, D386). Expected results were worked out by running the code: `tests/unit/trails/hunt.test.ts`, `scripts/hunt-check.mjs` and `scripts/hunt-flow-check.mjs` against the production build (26 Dec 2026). Run them on staging on phones; B to D need two phones, or a phone and a laptop. Report failures by number (A2, C3).

## 0. Test data

### 0. A group and a trail · 5 min · sysadmin
**Steps:**
1. On a phone open `/plan/lake-day-out`, choose **tomorrow**, keep two stops, set the group to 4 and tap **Plan it together**. Join the same plan on a second phone with another first name. Keep the plan's link. A and B run today; C and D run tomorrow, at the hunt's own time.
2. In the back office, Catalogue, **Guided gorge walk**, check **Treasure trail** has 10 treasures (the seed adds it).

## A. Opening a hunt

### A1. What's still in the way · 4 min · sysadmin
**Steps:**
1. Open **System → Hunts** and choose the gorge walk's trail under **From this trail**.
2. Paste the plan's link. Give the plan's day, 10:00 to 14:30, 1 marshal with a name and `024 777 0001`, **No, not at any point**, and tick the three yeses.
3. Change the end to 12:00 and untick **Lunch with a view**.

**Expected:** 1: "Before it can open" lists the plan's link, the day, a marshal, the road question and three things to confirm; "By the water: by the water, never in a hunt" is under the treasures. **Open the hunt** can't be tapped. 2: "4 people on the plan.", "Keep it to 3 hours" and "Lunch with a view is open only 12:00 to 15:00: leave it out or move the hunt". 3: "Nothing in the way."

### A2. Too late in the day · 1 min · sysadmin
**Steps:**
1. After A1, set 16:00 to 18:00.

**Expected:** "End by …: the sun sets about …", an hour apart.

### A3. Open it and print the cards · 3 min · sysadmin
**Steps:**
1. Give a start and an end an hour later that suit you tomorrow, and a prize. Tap **Open the hunt**.
2. Tap **Print**.

**Expected:** 1: the cards page: a list of which card goes where, and one card a treasure with a word and a two-digit number. 2: the preview has the list, then the cards, and nothing of the back office.

### A4. One hunt a plan · 1 min · sysadmin
**Steps:**
1. Go back to Hunts and fill the form again with the same plan.

**Expected:** "This plan has a hunt already: call that one off first".

### A5. A road to cross · 2 min · sysadmin
**Steps:**
1. As in A1 with everything in place, choose **Yes, and a marshal stands there the whole time** and name your one marshal.
2. Add a second marshal, `Abena` and `024 777 0002`, and choose her. Under **Where must nobody go?** write `The main road and the well`.

**Expected:** 1: "4 people need 2 marshals, counting the one at the crossing". 2: "Nothing in the way." Opened, the players read both before **I'm ready** and again above the map.

## B. The lobby

### B1. The way in · 2 min · guest
**Steps:**
1. On both phones open the plan's page and tap the hunt's name.
2. Open the same `/hunt/…` address in a private window.

**Expected:** 1: "Everyone starts together in" with a clock counting down, the teams, and nobody's hints. 2: "Only the people in the plan can see its hunt." and not the hunt's name.

### B2. Teams · 3 min · guest
**Steps:**
1. On each phone join a different team. On one tap **Rename** and give `The Lost Goats`, then on the other try the same name, then `goats.com`.

**Expected:** each phone shows the other's choice within 15 seconds. The second gets "Another team has that name.", then "Use 2 to 24 letters or numbers, and no links."

### B3. The safety lines · 2 min · guest
**Steps:**
1. Tick three of the four lines, then the fourth, then **I'm ready**.

**Expected:** the button works only with all four. Then "You're ready." and how many of the team are.

## C. Playing

### C1. The start · 2 min · guest
**Steps:**
1. On the day, keep both phones open as the clock reaches 00:00. Before it does, set one phone's own clock a few minutes wrong.

**Expected:** both turn to the hunt in the same second or two: **Hunt** and **Leaderboard** at the top, "No flags yet" and a spot for each treasure.

### C2. A card · 3 min · guest
**Steps:**
1. Tap a spot. Then **I found a card**, type `goat 11`, then a word from the cards list in small letters.
2. Look at the other phone.

**Expected:** 1: the spot's hint shows above the map. "That isn't on a card in this hunt. Check the word and the number.", then the treasure's name and story, and "Take your time to the next one." 2: a flag with the team's number is up within 15 seconds, and tapping it gives the hint, not the name.

### C3. The wait · 2 min · guest
**Steps:**
1. Go back to the hunt on the phone that found one.

**Expected:** the button says "Your next find counts from …", 10 minutes (by default) after the find, and can't be tapped until then.

### C4. Two views, one score · 2 min · guest
**Steps:**
1. Tap **Leaderboard**, then **Hunt**, on both phones.

**Expected:** the finder reads "You're ahead by one", the other "One behind …". The numbers agree in both views.

### C5. Guessing · 1 min · guest
**Steps:**
1. On the phone with no find, type five words that aren't on a card, then one that is.

**Expected:** the sixth says "That's a lot of tries. Wait five minutes, then read the card again.", though the word is right. It counts five minutes later.

## D. The end

### D1. Time's up · 2 min · guest
**Steps:**
1. Keep both phones open at the end.

**Expected:** "You win it" on one and "… win it" on the other, the prize, both teams' finds, every treasure's story, and no number to call.

### D2. Called off · 3 min · sysadmin
**Steps:**
1. Open a new hunt for the plan (A3), then in the list tap **Call it off** and write `Rain is coming: meet at the gate`.

**Expected:** within 15 seconds the phones with the hunt open say "This hunt was called off." with those words. The plan's page keeps the link: "This hunt was called off. See why."

## E. Settings

### E1. A shorter wait · 3 min · sysadmin
**Steps:**
1. In **System → Planner**, **Go hunts**, set **Between a team's finds** to 2 minutes with a reason. Open a new hunt and find two cards. Put it back to 10.

**Expected:** the second counts 2 minutes after the first. A hunt opened before the change keeps 10.
