# Senchi test plan: rules

Tests for System → Rules (#1086, D430). Expected results were worked out by running the code: `scripts/rulebook-check.mjs` and `tests/unit/rules/rulebook.test.ts` against the production build (27 Dec 2026). Run them on staging, as a sys-admin with two-step sign-in on. Report failures by number (A2).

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

**Expected:** Eleven wait: R2, R3, R8, R22, R23, R24, R25, R27, R28, R37 and R38. Thirteen are measured, R1, R4 and R5 among them. **Partly measured** has R19, R30 and R31, and each says which part when opened.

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

## D. Playbooks

### D1. All off · 2 min · sysadmin
**Steps:**
1. Open System → Rules and read **What needs you**. Press **Playbooks**.

**Expected:** "Nothing runs yet: every playbook is off." The panel lists six, for R5, R18, R6, R2, R3 and R31, each level 1, and each switch says **Off**.

### D2. Switch one on · 3 min · sysadmin
**Steps:**
1. In **Playbooks**, set **R31 · A stop rule is met: the banner** to **On**, say why and save.
2. Set it back to **Off** the same way.

**Expected:** The button says **1 of 6 on**, then **all off**. The history has both changes with why.

### D3. A task, done and undone · 6 min · sysadmin
**Steps:**
1. Open R31, set **Any quarter keeping under** to 60, say why and save. Switch R31's playbook on.
2. Wait for the next hour (it looks at 52 minutes past), then open System → Rules.
3. Press **Do it**. Open System → Taxes.
4. Back in Rules, under **Done, and still in force**, press **Undo**.
5. Set R31 back to 18 and switch the playbook off.

**Expected:** One task, "R31 Put up: A stop rule is met", with what the last quarter kept and "The least is 60.0%." (only if something was sold in the last quarter; otherwise no task, since there is no number). After **Do it** the banner is at the top of System → Taxes too. After **Undo** it is gone, and the next hour doesn't write the task again.

### D4. Saying no · 3 min · sysadmin
**Steps:**
1. With a task waiting as in D3, press **Decline** and then **Decline** again without a reason.
2. Write why and press **Decline**.

**Expected:** Without a reason the button can't be pressed. With one the task leaves the list and is under **Earlier**, with why.

## E. Approvals

### E1. Asking for a refund · 4 min · sysadmin
**Steps:**
1. In System → Approvals press **Ask for a refund**. Use a paid test booking's payment reference, GH₵50, and why.
2. Try it again with an amount above what was paid.

**Expected:** The first is under **Waiting (1)**: what goes back, what is left on the payment after it, why, your name and when it runs out (48 hours). You see "You asked for this money, so somebody else has to approve it." and **Take it back**, and no **Approve**. The second is refused with what is left on the payment.

### E2. Making it less, then yes · 5 min · sysadmin
**Steps:**
1. As another sys-admin with two-step sign-in, open E1's request, press **Change**, type 60, then 30, and press **Change it**.
2. Press **Approve**. Open System → Payments.

**Expected:** The box doesn't go above 50. After the change it says "amount from GH₵50 to GH₵30, by" and your name, and still waits. After **Approve** it is under **Answered**, and the payment has one refund of GH₵30.

### E3. Changed since you opened it · 5 min · sysadmin
**Steps:**
1. Ask for GH₵50 on another payment. As the second sys-admin, open Approvals and leave it open.
2. In another tab, refund GH₵20 of the same payment in System → Payments.
3. Back in the first tab, press **Approve**.

**Expected:** "This has changed since you opened it, so nothing was done. Read it again, then decide." What is left on the payment is GH₵20 less, and no GH₵50 went back.

### E4. Saying no · 2 min · sysadmin
**Steps:**
1. On a waiting request press **Decline**, write why and press **Decline**.

**Expected:** It is under **Answered** as **Declined**, with why and your name. Nothing was refunded.

### E5. Without two-step sign-in · 2 min · sysadmin
**Steps:**
1. As a sys-admin without two-step sign-in, press **Approve** on somebody else's request.

**Expected:** "Two-step sign-in required", and it still waits.
