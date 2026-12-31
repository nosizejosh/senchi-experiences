# Senchi test plan: rules

Tests for System → Rules (#1086, D430), System → Costs and cash (#1091, D432), System → Control room with its risks (#1088, #1125, D446 to D448), System → Corrective actions (#1126, D478, D479) and System → Channel cost (#1097, D501, D502). Expected results were worked out by running the code: `scripts/rulebook-check.mjs`, `scripts/rule-entries-check.mjs`, `scripts/control-room-check.mjs`, `scripts/risk-check.mjs` and `tests/unit/rules/rulebook.test.ts` against the production build (27 Dec 2026). Run them on staging, as a sys-admin with two-step sign-in on. Report failures by number (A2).

## 0. Test data

### 0. Sign in and turn on two-step sign-in · 5 min · sysadmin
**Steps:**
1. Sign in as a sys-admin and turn on two-step sign-in in **Settings → Security**.
2. For B3 and B4, have a second sys-admin without it.

## A. Reading the rules

### A1. The list · 3 min · sysadmin
**Steps:**
1. Open **System → Rules**.
2. Read the labels under **Money**.

**Expected:** Nine subjects and 39 rules. R1 says **Keep at least: 20% · Never under: 18%**, **Measured**, **Under the least to keep: level 1** and **Under the floor: level 1, meant for 3**. R5 says **At most, overall: 1.50%**. Each has your name, or the first admin's, as its owner.

### A2. Find one · 2 min · sysadmin
**Steps:**
1. Type `R17`. Clear it and type `refunds`.
2. Clear it and choose **Not enforced yet**.

**Expected:** Only R17, **Blocked in code** and **Block**. Then the rules that speak of refunds, R5 among them. Then R9 only, and opening it says **Partly built** above what is meant to happen, and that ads never logged aren't stopped.

### A3. A limit kept elsewhere · 2 min · sysadmin
**Steps:**
1. Open R18 and tap the link under **Time to answer**.

**Expected:** The time is the one on System → Bookings, 4 hours unless it was changed, and the link opens that page.

### A4. On a phone · 2 min · sysadmin
**Steps:**
1. Open the page on a phone, then open R8.

**Expected:** Nothing runs off the side. All seven limits can be read and changed, and the sheet closes with its cross.

### A5. What is measured and what waits · 2 min · sysadmin
**Steps:**
1. Choose **Pending a measure**, then **Measured**.

**Expected:** Three wait: R22, R24 and R25. Fifteen are measured, R1, R2, R3, R23 and R38 among them. **Partly measured** has R19 and R30, and each says which part when opened.

## B. Changing one

### B1. A limit, with why · 3 min · sysadmin
**Steps:**
1. Open R7, set **One company, at most** to 25, write `Testing` under **Why** and press **Save**.
2. Set it back to 20 the same way.

**Expected:** Before saving it says **One company, at most: 20% → 25%**. After, the list says 25%. The history has both changes, yours, newest first, with why.

### B2. What it refuses · 3 min · sysadmin
**Steps:**
1. Open R1, set **Keep at least** to 15 and save with a reason.
2. Open R5's level and look at **2 · Do, then tell**.

**Expected:** "The floor can't be above the least to keep.", and nothing is saved. Level 2 can't be picked, and below it says it opens after 20 responses accepted unchanged and this rule has 0.

### B3. Without two-step sign-in · 2 min · sysadmin
**Steps:**
1. As a sys-admin without two-step sign-in, change R7 and save.

**Expected:** "Two-step sign-in required", and R7 stays as it was.

### B4. Another owner · 3 min · sysadmin
**Steps:**
1. Open R20, choose another sys-admin as **Owner**, say why and save. Give it back by choosing the first name, **(the platform's owner)**.

**Expected:** The list shows their name on R20 only. The history has both, by name.

### B5. Two people at once · 3 min · sysadmin
**Steps:**
1. Open R7 in two tabs. Save 22 in the first, then 24 in the second.

**Expected:** The second says someone saved R7 since you opened it. Opened again, it says 22. Set it back to 20.

### B6. How the rules work · 3 min · sysadmin
**Steps:**
1. Tap **How the rules work**, set **Work the measures out again for the last** to 40, say why and save. Set it back to 35.
2. Try 121.

**Expected:** Both saves are in its history. 121 isn't taken: the most is 120 days.

## C. Costs and cash

Use months and days nobody has entered yet, and take off what you entered when you are done. No two-step sign-in is needed.

### C1. A month of fixed costs · 4 min · sysadmin
**Steps:**
1. Open **System → Costs and cash**. Read **Missing**.
2. Choose last month. Type `1,234.50` for People and `300` for Tools, and press **Save the month**.
3. Type `0` on the four other lines and save.

**Expected:** Before, last month is among what is missing. After step 2 the table has People GH₵1,234.50, Tools GH₵300, a total of GH₵1,534.50 and **Missing** on the other four, and **Missing** at the top names those four. After step 3 last month is missing nothing. The table has your name and the time.

### C2. What it refuses · 2 min · sysadmin
**Steps:**
1. For last month's Tools type `1.234,50`, then `-5`, saving each.
2. Under **Cash**, choose tomorrow in the day's box.

**Expected:** Each is refused, such as "-5" isn't an amount in cedis, such as 1234.50, and Tools stays as it was. Tomorrow can't be chosen.

### C3. Put one right · 3 min · sysadmin
**Steps:**
1. Enter last month's Tools again as `350`.
2. Press the cross beside Legal and **Take it off**.
3. Open **Corrected or taken off**.

**Expected:** Tools says GH₵350. Legal is **Missing**, in the table and at the top, not GH₵0. The list at the bottom has GH₵300 for Tools and GH₵0 for Legal, with your name and when each stopped counting.

### C4. A cash balance · 2 min · sysadmin
**Steps:**
1. Under **Cash**, type today's balance for Bank only.
2. Type Paystack's too and save.

**Expected:** With one of the two, **Save the balance** can't be pressed. After step 2 no balance is missing, and the list has both, with your name.

### C5. Ad spend, and a channel that stops · 4 min · sysadmin
**Steps:**
1. Under **Ad spend**, enter `20` for the channel `testads`, campaign `Easter 2027`, three days ago. Do the same for the campaign `summer`.
2. Enter `0` for `testads`, `summer`, two days ago.
3. Enter `0` for `testads` with no campaign, two days ago.

**Expected:** After step 1 the two days since, yesterday's included, are missing for both, and the first is listed as easter-2027. After step 2 only easter-2027's are. After step 3 none is.

### C6. A CSV with mistakes in it · 4 min · sysadmin
**Steps:**
1. Under **Ad spend**, open **Import a CSV** and paste these lines, with yesterday's date in place of DAY:
   `date,channel,campaign,amount`
   `DAY,testads,csv,12.50`
   `2027-02-30,testads,csv,5`
   `DAY,testads,csv`
2. Press **Check it**, then **Save 1 row**.

**Expected:** 1 row can be saved. Lines 3 and 4 can't: "2027-02-30" isn't a day on the calendar, and 3 columns, not 4. Nothing is listed until you save; then the first row is, **from a CSV**, and the two that weren't read stay on screen. Take the row off again.

### C7. Two people at once · 3 min · sysadmin
**Steps:**
1. Open the page in two tabs. In the first save `400` for last month's Tools.
2. In the second, without refreshing, type `500` for Tools and save. Then refresh it.

**Expected:** The second says "Someone changed Tools since you opened this. Nothing was saved: refresh to see theirs." Refreshed, it says 400.

### C8. On a phone · 2 min · sysadmin
**Steps:**
1. Open the page on a phone and go through the three tabs.

**Expected:** Nothing runs off the side; the table of months scrolls inside its own box. Amounts open the number keyboard.

## D. The control room

What the numbers are depends on the bookings there are. These check that the page says what it has, and why it hasn't.

### D1. From the top · 3 min · sysadmin
**Steps:**
1. Open **System → Control room** and read down to **Every rule**.

**Expected:** Three gates, each with how many of its needs are met. Four stop rules: 30 Sept 2027 and 30 Jun 2028 with the days left, then what was kept in the last quarter and the cash. This month's sales, with break-even or why it isn't known. Seven AI desks, each with its cap. In Gate 3, **Days run without the owner** and **VAT** both say the app doesn't keep them.

### D2. A number that isn't there · 2 min · sysadmin
**Steps:**
1. Choose **No number**.
2. Open R22.

**Expected:** Each rule in the list says why in a few words, and none has a colour. R22 says it waits for a part of the app that isn't built yet (#1107).

### D3. A lead left too long, from inside to crossed · 8 min · sysadmin
**Steps:**
1. In **System → Pipeline**, add a company, `Control test`, with the next step `Ring them` on the day five days ago. Every other open lead needs a next step from today on.
2. Wait until 10 minutes past the next hour. Open the control room and find R13.
3. In **System → Rules**, set R13 to 5 days, with a reason. Go back and refresh. Then set it to 4.
4. Set it back to 7 and mark the lead lost.

**Expected:** R13 says **5 days**. With 7 it is **Inside**. With 5 it is **Close**. With 4 it is **Crossed**, moves to the top, and says "Draft the follow-up for whoever holds the lead."

### D4. What is behind a number · 3 min · sysadmin
**Steps:**
1. Under **Gate 1**, tap the number beside **Paid bookings**.
2. Tap one of the codes.

**Expected:** The list has as many as the number said, by their codes, with no guest's name. The code opens that booking, or its story in Activity if you aren't in that host's team.

### D5. A rule, open · 3 min · sysadmin
**Steps:**
1. Open a rule that has a line drawn on its tile. Move along the line, then open **Every day in a table**.
2. Tap **Its limits and history**.

**Expected:** The line's reading changes with the day, and the table has the same numbers, newest first. The button opens System → Rules with that rule already open.

### D6. What counts as close · 3 min · sysadmin
**Steps:**
1. At the bottom, set **Amber within** to 0, say why and save. Then set it back to 10.
2. Try 51.

**Expected:** With 0 no rule says **Close** for being near its limit. Both saves are in the history. 51 isn't taken: the most is 50%.

### D7. On a phone · 2 min · sysadmin
**Steps:**
1. Open the page on a phone, go to the bottom, then open a rule and close it.

**Expected:** Nothing runs off the side. The gates, the desks and the rules are one under the other, and the sheet closes with its cross.

### D8. Something to do in every open area · 4 min · sysadmin
**Steps:**
1. In **System → Atlas**, see that a scout area is open. The next day, open **System → Control room** and find R23.
2. Open it, then tap **What is behind it** on a line with a place's name.

**Expected:** 1: **Crossed** while any open area and kind is short, with how many have enough, out of nine for each open area, as "1 of 9" with one area open. Open, that share comes first, then a line for each one short, named as "Atlas test · Craft": "0 bookable", "At least 1", or "2 found", "At least 3". With none short it is **Inside**; with no area open it has no number. 2: the experiences counted, by name and stage, as the atlas is now. No phone number or contact name.

## E. Risks and dates to keep

### E1. The plan's sixteen · 3 min · sysadmin
**Steps:**
1. Open **System → Control room** and go to **Risks**.

**Expected:** Sixteen the first time, the highest score first: **Bookings come too slowly**, 20 (4 × 5), then **The owner's hours run out**, 16, and **VAT falls on the full guest price**, 15. The last four are 8. Each has its warning rules under it with their colours, or says no rule warns of it.

### E2. Review one · 2 min · sysadmin
**Steps:**
1. Open **Fraud** and press **Reviewed, nothing to change**.
2. Open it again and read **History**.

**Expected:** It says **reviewed today**. The history's first line is **Reviewed, nothing changed**, with your name and the time.

### E3. A new score, with why · 4 min · sysadmin
**Steps:**
1. Open **Fraud** and set **How likely** to 5. Try to save without a reason.
2. Write `Two chargebacks this week` and save.
3. Set it back to 3 the same way.

**Expected:** **Save** can't be pressed without a reason. Then Fraud is 15 (5 × 3) and moves up. The history has **How likely: 3 → 5** with your reason.

### E4. Close one and open it again · 3 min · sysadmin
**Steps:**
1. Add a risk, `Test risk`, with **How likely** and **How bad** at 1 and `Nothing` under **What is done about it**.
2. Open it, choose **It is no longer a risk…**, say why and close it.
3. Open **Closed**, then the risk, and open it again with a reason. Close it once more.

**Expected:** It is last, with 1. Closed, it is only under **Closed**, and its fields can't be changed. Opened again it is back in the list, reviewed today.

### E5. A paper with no date · 3 min · sysadmin
**Steps:**
1. Under **Dates to keep**, open **Add a date**. Name it `Test licence`, leave the day empty and add it.
2. Find R38 under **Every rule**.

**Expected:** It is among the first with **It needs a date** and **No number**, and the box at the top of the page counts one more missing date. R38 has no colour while any paper has none, unless something else is due.

### E6. A paper that is due, and renewed · 5 min · sysadmin
**Steps:**
1. Open `Test licence`. Type the day 20 days from today, 12 for **Comes round every**, a reason, and save.
2. Find R38 and press its button.
3. Open `Test licence`, press **Renewed to**, give a reason and save. Then close it: **It isn't needed any more…**

**Expected:** It says **Lapses in 20 days** and **Crossed** at once. R38 is **Crossed** and its button says how many papers there are to renew; it leads back to **Risks**. Renewed, it lapses a year later, says **Inside**, and R38's button no longer counts it.

### E7. A crossed rule and its risk · 2 min · sysadmin
**Steps:**
1. Do D3 up to where R13 is **Crossed**.
2. Open **The owner's hours run out**, add R13 to its warning rules, say why and save. Take it off again after.

**Expected:** With R13 the risk is **Crossed**, and still 16. Without it, it has the colour of R14 again.

### E8. Two people at once · 3 min · sysadmin
**Steps:**
1. Open **Fraud** in two tabs. Review it in the first.
2. In the second, change **How bad**, give a reason and save.

**Expected:** The second says "Someone changed this since you opened it. Close it and open it again to see theirs." Closed and opened again, it can be saved.

## F. Playbooks

### F1. All off · 2 min · sysadmin
**Steps:**
1. Open System → Rules and read **What needs you**. Press **Playbooks**.

**Expected:** "Nothing runs yet: every playbook is off." The panel lists fifteen: one each for R5, R18, R6, R2, R3, R31, R28 and R8, two each for R26 and R27, and three for R11, which say "the first one waits for a yes". Each is level 1, and each switch says **Off**.

### F2. Switch one on · 3 min · sysadmin
**Steps:**
1. In **Playbooks**, set **R31 · A stop rule is met: the banner** to **On**, say why and save.
2. Set it back to **Off** the same way.

**Expected:** The button says **1 of 14 on**, then **all off**. The history has both changes with why.

### F3. A task, done and undone · 6 min · sysadmin
**Steps:**
1. Open R31, set **Any quarter keeping under** to 60, say why and save. Switch R31's playbook on.
2. Wait for the next hour (it looks at 52 minutes past), then open System → Rules.
3. Press **Do it**. Open System → Taxes.
4. Back in Rules, under **Done, and still in force**, press **Undo**.
5. Set R31 back to 18 and switch the playbook off.

**Expected:** One task, "R31 Put up: A stop rule is met", with what the last quarter kept and "The least is 60.0%." (only if something was sold in the last quarter; otherwise no task, since there is no number). After **Do it** the banner is at the top of System → Taxes too. After **Undo** it is gone, and the next hour doesn't write the task again.

### F4. Saying no · 3 min · sysadmin
**Steps:**
1. With a task waiting as in F3, press **Decline** and then **Decline** again without a reason.
2. Write why and press **Decline**.

**Expected:** Without a reason the button can't be pressed. With one the task leaves the list and is under **Earlier**, with why.

## G. Approvals

### G1. Asking for a refund · 4 min · sysadmin
**Steps:**
1. In System → Approvals press **Ask for a refund**. Use a paid test booking's payment reference, GH₵50, and why.
2. Try it again with an amount above what was paid.

**Expected:** The first is under **Waiting (1)**: what goes back, what is left on the payment after it, why, your name and when it runs out (48 hours). You see "You asked for this money, so somebody else has to approve it." and **Take it back**, and no **Approve**. The second is refused with what is left on the payment.

### G2. Making it less, then yes · 5 min · sysadmin
**Steps:**
1. As another sys-admin with two-step sign-in, open G1's request, press **Change**, type 60, then 30, and press **Change it**.
2. Press **Approve**. Open System → Payments.

**Expected:** The box doesn't go above 50. After the change it says "amount from GH₵50 to GH₵30, by" and your name, and still waits. After **Approve** it is under **Answered**, and the payment has one refund of GH₵30.

### G3. Changed since you opened it · 5 min · sysadmin
**Steps:**
1. Ask for GH₵50 on another payment. As the second sys-admin, open Approvals and leave it open.
2. In another tab, refund GH₵20 of the same payment in System → Payments.
3. Back in the first tab, press **Approve**.

**Expected:** "This has changed since you opened it, so nothing was done. Read it again, then decide." What is left on the payment is GH₵20 less, and no GH₵50 went back.

### G4. Saying no · 2 min · sysadmin
**Steps:**
1. On a waiting request press **Decline**, write why and press **Decline**.

**Expected:** It is under **Answered** as **Declined**, with why and your name. Nothing was refunded.

### G5. Without two-step sign-in · 2 min · sysadmin
**Steps:**
1. As a sys-admin without two-step sign-in, press **Approve** on somebody else's request.

**Expected:** "Two-step sign-in required", and it still waits.

## H. Corrective actions

For these, have a paid test booking whose trip was yesterday (the Test Lab's tools make one), and another paid one of GH₵600 or more.

### H1. Nothing to do yet · 2 min · sysadmin
**Steps:**
1. Open **System → Corrective actions**. Open **What opens one, and how long each step may take**.

**Expected:** Four counts: Open, Late, Came back and To check. If nothing has gone wrong since the app started looking, all are 0 and it says from which day it looks. There is no button to add one. By default the steps are 24 hours, 7 days and 30, and it is looked at again 30 days after it closed.

### H2. A low rating opens one · 4 min · sysadmin
**Steps:**
1. As the guest of yesterday's booking, give a stop 2 stars on the booking page.
2. Wait ten seconds and open System → Corrective actions, without pressing **Look now**.
3. Press **Look now**, wait a few seconds and refresh.

**Expected:** One record, already there: "2 stars for" and the stop's name, at **Contain it**, by this time tomorrow, with the booking's code and no guest's name. The look adds nothing.

### H3. Goodwill, under and at the amount · 4 min · sysadmin
**Steps:**
1. In System → Payments refund GH₵499 of the larger booking as a goodwill. **Look now**, and refresh.
2. Refund GH₵1 more of it. **Look now**, and refresh.

**Expected:** Nothing after the first. After the second, one record: "GH₵500 went back as goodwill".

### H4. The guest's name is refused · 2 min · sysadmin
**Steps:**
1. Open H2's record. Write a sentence with the guest's name and press **It is contained**.
2. Put a phone number in its place, and try again.
3. Use the booking's code instead.

**Expected:** "Leave the guest's name out. The booking's code is enough." Then "Leave phone numbers and email addresses out. The booking's code is enough." Then it is contained, and asks for the cause.

### H5. It can't close without something lasting · 6 min · sysadmin
**Steps:**
1. On the same record choose a cause and say why. On **Put it right** tick **It changed the app's code** and leave the pull request empty.
2. Untick it, and save the step.
3. On **Stop it coming back** choose **A rule's limit**.
4. In System → Rules change R12's limit to 4, with a reason. Open the record again, choose **A rule's limit**, and choose the change.
5. Say what changed and press **Close it**.

**Expected:** With the box ticked the button waits for a pull request. Before the change the list says "Nothing of this kind has changed since this opened". After it, the list has R12's change from 3 to 4. The record closes and is under **Closed, and being watched**, looked at again 30 days from today. Put R12's limit back to 3 after.

### H6. It came back · 3 min · sysadmin
**Steps:**
1. Open the record you closed. Read the box under the steps.
2. Write how you know, and press **It came back**.

**Expected:** There is no **It held** yet: it is too soon. After **It came back** the record is at **Contain it** again, with **Came back** beside it, **Came back** counts 1, and what you did the first time is under **What happened**, round 1.

### H7. A wrong AI answer · 3 min · sysadmin
**Steps:**
1. In System → Concierge open a saved chat. Under one of the concierge's answers press **This answer was wrong**, say what it should have said, and press **Open a corrective action**.
2. Press the link that takes its place.

**Expected:** "Corrective action #" and its number "opened". The guest's own messages have no such button. The link opens that record.

### H8. The control room · 2 min · sysadmin
**Steps:**
1. Open **System → Control room** and find R37.

**Expected:** **Inside** when none is late, with **Running late** 0. Its button says how many are open, late and came back, and opens the page.

### H9. Whose they are · 3 min · sysadmin
**Steps:**
1. At the bottom of Corrective actions, give **Low rating** to another sys-admin, with a reason, and save.

**Expected:** The open low rating has their name. Without two-step sign-in it is refused.

### H10. A day called off · 4 min · sysadmin
**Steps:**
1. In System → Payments' test console, or as a guest, pay for a new test booking of GH₵600 or more. Cancel it as the guest. **Look now**, and refresh.
2. Pay for another one like it. In Bookings open it, and cancel it with a full refund. **Look now**, and refresh.

**Expected:** Nothing after the first: a guest's own cancellation is no failure. After the second, one record whose title ends "went back when the day was called off", with the booking's code.

## I. Channel cost

On staging, with **System → Channel cost** (#1097, D501, D502). Set up first: in **System → Rules** set R9's **Ratings a product needs first** to 1, and at the bottom of Channel cost set **Bookings a product needs before its average counts** to 1. You need one product on sale with a rating and a paid booking, and one with no rating (Ratings A sets one up). Put both settings back at the end.

### I1. Off until switched on · 3 min · sysadmin
**Steps:**
1. Open **System → Channel cost** before anybody has switched it on.
2. At the bottom, choose **On**, press **Review and save** and say why.

**Expected:** 1: **Channel cost is off**, and only the settings below it. 2: The page has **By channel and product** with "No campaign is logged yet.", **Running** and **Log a campaign**. Without two-step sign-in the save is refused.

### I2. A product with too few ratings · 2 min · sysadmin
**Steps:**
1. Under **Log a campaign**, open **What it sells**.

**Expected:** The product with no rating says **0 of 1 ratings** after its name and can't be chosen. The one with a rating can.

### I3. Log one, and a day nobody entered · 4 min · sysadmin
**Steps:**
1. Log channel `tiktok`, campaign `Test Cruise`, the product with a rating, started three days ago.
2. Log the same again.
3. In **Costs and cash**, **Ad spend**, enter GH₵10 for `tiktok`, `Test Cruise` on the day it started, and on the day after. Open Channel cost again.
4. Enter yesterday's GH₵10 too, and look again.

**Expected:** 1: "Test Cruise is logged.", and it is listed as `test-cruise on tiktok`, **Can't say yet**, with "A day it ran has no spend entered." 2: "That campaign is logged already, and still running. End it first." 3: Still **Can't say yet**: yesterday is missing, not 0. 4: **Spent** GH₵30, **Bookings won** 0, **Cost to win one** "Over GH₵30, none won yet".

### I4. The most it may cost is the product's own · 4 min · sysadmin
**Steps:**
1. Read **The most it may cost** and the line under it.
2. In System → Rules, set R8's **At most, of what a booking leaves us** to 50% and look again. Put it back to 25%.

**Expected:** 1: 25% of what the line says a booking of it leaves us, with how many bookings that is over. 2: Twice as much.

### I5. Ads nobody logged · 2 min · sysadmin
**Steps:**
1. In Costs and cash, enter GH₵15 of ad spend for `youtube`, `sunset`, yesterday. Open Channel cost.

**Expected:** **Spent on ads nobody logged** lists "sunset on youtube: GH₵15, 0 bookings".

### I6. Over for its days, with nothing the app can pause · 8 min · sysadmin
**Steps:**
1. Set R8's **A breach after** to 1 day, and enter GH₵5,000 for `test-cruise` yesterday (it corrects the GH₵10).
2. In System → Rules, **Playbooks**, switch on **R8 · A campaign costs too much to win a booking: pause its ad set**.
3. After the next 52 minutes past the hour, open System → Rules.
4. Press **Do it**. Put R8's days back to 7.

**Expected:** 1: **Over its limit**, and "Over for 1 day in a row: rule R8 is crossed." 3: A task, **Pause ads: test-cruise on tiktok, for** your product. It says the app can't pause this one, as no ad set at Meta is named for it. 4: **Done**: "Paused by hand, as you said. The app changed nothing."

### I7. End one · 2 min · sysadmin
**Steps:**
1. Press **It ended** beside `test-cruise`, give yesterday, press **End it**.
2. Log `tiktok`, `test-cruise` again, started yesterday.

**Expected:** 1: "test-cruise is logged as ended. This stops nothing where it runs.", and it is under **Ended**. 2: "That name was in use until" yesterday's date.

### I8. On a phone · 2 min · sysadmin
**Steps:**
1. Open the page on a phone.

**Expected:** Each campaign's figures are two to a row, nothing runs off the side, and every button can be tapped.
