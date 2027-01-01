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

**Expected:** 1: "With thanks to Hill Road Mall" is on every card, and not on the list of where they go. The hunt's page, its lobby and its result don't name it. 2: "GH₵500.00 agreed, arrived" and the day; **Take it off** is gone. 3: with 2 players, "Too few people played to give numbers without saying who they were." With 5 or more: how many played, how many finished ("not given" when only one or two did, or didn't), and "Clips shared:" and a number.

## H. Ticket holders play

Start with F2's hunt: least 4, most 6, its second day a week later, its product on sale. H2 needs two phones.

### H1. Set the scene · 8 min · sysadmin
**Steps:**
1. Put `Test ticket hunt` on sale for a new day 20 days ahead, as in F1 and F2, with the prize `Lunch for the winning team`. Put its product on sale.
2. Book 3 tickets on its page and pay, then book 1 more as another guest and pay. Keep both bookings' links.
3. After the cutoff (72 hours before the start) look under **By the ticket** and tap **Open the hunt**. Choose 2 teams, name one marshal with a number, say nobody crosses a road, tick the three yeses and open it.

**Expected:** 1: it is listed as **On sale**. 3: before the cutoff the button isn't there. After it, the card says **Goes ahead**, "4 had paid when it was decided." and "Nobody can join a team yet: name its marshals and open the hunt." The form has no plan, day or times to fill in, and says "4 people have a ticket, or are paying for one now." Opened, the list says "by the ticket, Test ticket hunt", and one team has 4 still to come.

### H2. Its page · 3 min · guest
**Steps:**
1. Before anyone has bought, open the hunt's page, `/experiences/test-ticket-hunt`.
2. Tap **+** and **−**.

**Expected:** 1: "Open to anyone" and "18 and over", the day, the prize, "Four more and it's on" over four empty spots, "0 have a ticket. It goes ahead with 4, and there's room for 6.", then "If there aren't 4 by" the cutoff, and that it moves to the second day or all your money goes back. 2: the number on the button and its total change together, and it stops at 6.

### H3. The card on the booking · 4 min · guest
**Steps:**
1. Open the booking for 3 tickets before the cutoff.
2. Open it again once the hunt goes ahead, and again once it has been opened (H1).

**Expected:** 1: under the ticket, "1 more" in words ("One more and it's on") with 3 of 4 spots filled, and **Bring a friend**. 2: "It's on", how many of you, the day and the time; first "The lobby opens once the marshals are set.", then **Open the lobby**.

### H4. 18 and over · 4 min · guest
**Steps:**
1. Tap **Open the lobby**. Tap **Take my place** with no name, then with `www.example.com`.
2. Write `Yaa`, tap **Take my place**, then **No, I'm not**.
3. Tap **Someone else has the phone now**, write `Yaa` again and tap **Yes, I'm 18 or over**.

**Expected:** 1: "Give a first name: letters only, up to 30." each time. 2: "Are you 18 or over?" with two sentences, then "This one is for 18 and over" and "I kept nothing about you." 3: the lobby, "You're with the friends on your booking.", You, and "3 on the way" when the fourth ticket is on your team.

### H5. Friends, and strangers · 4 min · guest
**Steps:**
1. In the lobby tap **Send the link** and open it on a second phone as `Kofi`. Look at the first phone again.
2. Open the other booking's link as `Ama`. Tap **Join** on the other team, then look at the first phone.

**Expected:** 1: each sees the other by first name within 15 seconds. 2: Ama is told "You came on your own, so you're on a team with room." After she changes team the first phone shows the other team as "1 here", never her name.

### H6. Another phone · 3 min · guest
**Steps:**
1. Let all 3 tickets in. Open the same link in a private window.
2. Tap `Kofi` and say yes. Look at Kofi's first phone.

**Expected:** 1: "All 3 tickets are in", with the three names. 2: the new window is in the lobby as Kofi, and has to say the safety lines again; the old phone shows "All 3 tickets are in".

### H7. It moved, and it doesn't suit · 4 min · guest
**Steps:**
1. On a booking whose hunt moved to its second day, open the booking.
2. Tap **Get my money back**, then **Keep them**. Tap it again, then **Yes, send it back**. Reload.

**Expected:** 1: "It moved to" the second day, why, and until when you can ask. 2: it asks once more before anything happens, and **Keep them** (**Keep it** for one ticket) goes back. After the yes, "You asked for your money back. A person is seeing to it", and it still says so after the reload. The booking isn't cancelled until staff do it.

### H8. Staff give it back · 3 min · sysadmin
**Steps:**
1. After H7 open **System → Payments**, card 8.
2. Open that booking and cancel it as the guest asked.

**Expected:** 1: one item: their hunt moved, they asked in time, cancel the booking. 2: the box shows all of it going back, whatever the terms and however long after they asked.

### H9. They change their mind · 3 min · sysadmin
**Steps:**
1. After H7 open **System → Hunts → By the ticket**, before the next count.
2. Tap **They keep their ticket**. Open the booking again, and **System → Payments**, card 8.

**Expected:** 1: the hunt names the booking: it "asked for their money back: cancel the booking." 2: the line goes and the number paid goes up by its tickets; the booking says "It moved to" with **Get my money back** again, and the item is gone from card 8.

## I. A group's quote for a public hunt

### I1. It takes its places · 6 min · sysadmin
**Steps:**
1. Put a hunt on sale as in F1 with the most at 20, and its product on sale. As a guest ask to book it for 12, and as another guest for 11. Price both in **Bookings**.
2. Pay the quote for 12. Look at the hunt under **By the ticket**, then try to book 9 tickets on its page.
3. Pay the quote for 11.

**Expected:** 2: "12 paid, 0 paying now", and 9 more can't be booked; 8 can. 3: the payment goes through, then the booking ends and all of it is refunded, since 23 would pass the 20. The hunt still says 12 paid.

## J. A clip in a hunt

Needs a hunt that is on, as in C1, on a phone with a camera.

### J1. Film, and share it · 5 min · guest
**Steps:**
1. Open the hunt before your team has found anything, then find the first card and go back to the hunt.
2. Under what you found, tap **Film a clip** and allow the camera. Record about 5 seconds and stop.
3. Tap **Share it**, then close the share sheet. Tap it again and send it to yourself. Play it.
4. Close the clip, then the camera.

**Expected:** 1: nothing about filming until there is a flag, then "Film where you found it". 2: the picture is straight away from the back camera; the count runs "1 of 20 seconds" and on. Then "Your clip", its length, "no sound", "Anyone else in it?", and "When you share it I add one to this hunt's count of clips. I never get the clip, or who shared it." There is no **Add to our album**. 3: what you sent plays, with the hunt's title, your team, the day and the site's name along the bottom. 4: you are back at the hunt, at the same button, and the camera's light is off.

### J2. No camera · 2 min · guest
**Steps:**
1. Tap **Film a clip** and refuse the camera.

**Expected:** "I can't use your camera. Allow it for this site in your phone's settings, then try again." and **Try again**. The hunt goes on as before.

### J3. What the sponsor is told · 3 min · sysadmin
**Steps:**
1. After J1's hunt ends, with a sponsor on it and 5 players or more, read its report. Share another clip from the result, and look again.

**Expected:** "Clips shared:" and how many were sent; one more after the second. With under 5 players there is no number at all.

## K. A sponsor's invoice

Start with a sponsor on a hunt for GH₵5,000, its money not arrived (G2, step 1).

### K1. Raise it, and void it · 6 min · sysadmin
**Steps:**
1. In **System → Hunts → Sponsors** look at the sponsored hunt. Tap **Who to bill** on the sponsor and give `Hill Road Mall Ltd`, an address and the TIN `C0012345678`.
2. Tap **Raise its invoice**, give `PO 12`, and raise it. Open its number.
3. Tap **Void the invoice** with a reason, open the same number again, and raise another.

**Expected:** 1: "To raise its invoice, say who to bill, above." until you do; then **Raise its invoice** is there. 2: a PDF, `Invoice SPN-2027-0001` or the next number, to Hill Road Mall Ltd with its TIN and PO 12, "Sponsorship of a treasure hunt on" the day, 5,000.00, and "Due by bank transfer". The hunt's title isn't on it. **Take it off** is gone. 3: the first says VOID and why; the second has the next number.

### K2. Its money, by month · 4 min · sysadmin
**Steps:**
1. Tap **The money arrived** and give today and a reference. Open the second invoice again.
2. Look at **Sponsors' money by month**, tap **Copy for a sheet** and paste it into one.
3. Look at **System → Rules**, R4, the next morning.

**Expected:** 1: "Paid" and the day. 2: this month has GH₵5,000.00 invoiced once and arrived, and nothing **not invoiced**; the paste is six columns. 3: both of R4's figures are up by the amount, less its taxes.
