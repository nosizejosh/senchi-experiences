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

## F. A public hunt by the ticket

### F1. Off, and what's still in the way · 6 min · sysadmin
**Steps:**
1. Open **System → Hunts → By the ticket**.
2. In **System → Planner, Hunts by the ticket** switch it on with a reason. In Catalogue add an experience `Test ticket hunt`: priced per person, instant, off sale, no start times. Write it a trail on foot with 3 treasures.
3. Back on the page (after 15 seconds) choose it, give a day 20 days ahead, 10:00 to 12:00, least 4, most 6. Then choose **Move everyone to a second day** and give the day before.

**Expected:** 1: "Selling hunts by the ticket is off", and no form. 3: first "Nothing in the way." and, under **What buyers are promised**, the least number, three days before the start and "all your money goes back". Then "The second day must come after the first" and "Confirm that whoever runs it has agreed to both days", and **Put it on sale** can't be tapped.

### F2. On sale · 5 min · sysadmin
**Steps:**
1. Put the second day a week after the first, tick that they agreed, and tap **Put it on sale**. Without two-step sign-in, turn it on in Settings → Security first.
2. Put the product on sale in Catalogue. On the site, plan **Lake day out** on that day for 2 with only this stop, book it and pay.

**Expected:** 1: it is listed as **On sale**, with "Nobody can buy yet: put its product on sale in Catalogue." 2: that line goes, and it says "2 paid, 0 paying now, least 4, most 6". Any other day can't be booked.

### F3. Call it off · 4 min · sysadmin
**Steps:**
1. Tap **Call it off**, write `Heavy rain all day` and confirm.
2. Look again after 5 minutes, and open the booking.

**Expected:** 1: the box says 2 players are refunded in full. 2: **Refunded**, "Called off: Heavy rain all day". The booking is cancelled with a full refund, whatever its terms, and its history has "Guest told about their hunt".

### F4. Its product can't change under it · 4 min · sysadmin
**Steps:**
1. With a hunt on sale (F2), open its product in Catalogue. Delete its start time, then add another, then take the product off sale.
2. After a hunt was refunded (F3), open the product and delete the closed date.

**Expected:** 1: each is refused: "A public hunt is on sale as this product". 2: refused: "A public hunt left this day when it was moved or refunded, so it stays closed."

## G. A sponsor

### G1. Its words · 4 min · sysadmin
**Steps:**
1. Switch on **System → Planner, Sponsors of hunts**. In **System → Hunts → Sponsors** add `Call 024 777 0001`, then `Hill Road Mall` with the line `www.hillroad.com`, then with `Open every day`.
2. Switch it on with a reason. Change its line.

**Expected:** 1: "No phone number in the name", "No web or email address in the line", then it is added, **Off**. 2: **On**; after the change, **Off** again.

### G2. On the cards, and its counts · 6 min · sysadmin
**Steps:**
1. Switch it on again. Put it on a hunt from A3 with 500 cedis, on the cards. Open that hunt's **Cards**.
2. Tap **The money arrived** and give today and a reference.
3. After that hunt has ended (D1), look again a few minutes later.

**Expected:** 1: "With thanks to Hill Road Mall" is on every card, and not on the list of where they go. The hunt's page, its lobby and its result don't name it. 2: "GH₵500.00 agreed, arrived" and the day; **Take it off** is gone. 3: with 2 players, "Too few people played to give numbers without saying who they were." With 5 or more: how many played, how many finished ("not given" when only one or two did, or didn't), and "Clips shared: not counted yet".

## I. A group's quote for a public hunt

### I1. It takes its places · 6 min · sysadmin
**Steps:**
1. Put a hunt on sale as in F1 with the most at 20, and its product on sale. As a guest ask to book it for 12, and as another guest for 11. Price both in **Bookings**.
2. Pay the quote for 12. Look at the hunt under **By the ticket**, then try to book 9 tickets on its page.
3. Pay the quote for 11.

**Expected:** 2: "12 paid, 0 paying now", and 9 more can't be booked; 8 can. 3: the payment goes through, then the booking ends and all of it is refunded, since 23 would pass the 20. The hunt still says 12 paid.
