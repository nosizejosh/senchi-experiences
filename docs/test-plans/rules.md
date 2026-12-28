# Senchi test plan: rules

Tests for System → Rules (#1086, D430) and System → Costs and cash (#1091, D432). Expected results were worked out by running the code: `scripts/rulebook-check.mjs`, `scripts/rule-entries-check.mjs` and `tests/unit/rules/rulebook.test.ts` against the production build (27 Dec 2026). Run them on staging, as a sys-admin with two-step sign-in on. Report failures by number (A2).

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

**Expected:** Nine subjects and 38 rules. R1 says **Keep at least: 20% · Never under: 18%**, **Measured**, **Under the least to keep: level 1** and **Under the floor: level 1, meant for 3**. R5 says **At most, overall: 1.50%**. Each has your name, or the first admin's, as its owner.

### A2. Find one · 2 min · sysadmin
**Steps:**
1. Type `R17`. Clear it and type `refunds`.
2. Clear it and choose **Not enforced yet**.

**Expected:** Only R17, **Blocked in code** and **Block**. Then the rules that speak of refunds, R5 among them. Then R9 only, and opening it says **Not enforced yet** above what is meant to happen.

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

**Expected:** Nine wait: R13, R22, R23, R24, R25, R27, R28, R37 and R38. Sixteen are measured, R1, R2, R3 and R8 among them. **Partly measured** has R19 and R30, and each says which part when opened.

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
