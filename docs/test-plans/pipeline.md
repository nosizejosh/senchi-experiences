# Senchi test plan: pipeline

Tests for 82Brands' pipeline of companies, institutions, organisers and sponsors (#1095, D439, D440). Expected results were worked out by running the code: `scripts/pipeline-check.mjs` and `tests/unit/pipeline/pipeline.test.ts` against the production build (27 Dec 2026). Run them on staging as a sys-admin. Report failures by number (A2).

## 0. Test data

### 0. A request and a CSV · 5 min · sysadmin
**Steps:**
1. Turn on two-step sign-in in **Settings → Security** if it is off.
2. Plan `/plan/team-day-out` for 20 people about 40 days from now and send the request. Write down its code.
3. Save this as `leads.csv` in Notepad:

```
name,kind,stage,value,next,nextDate,contact
Test Bank,corporate,Target,"12,000",Ring HR,12/02/2027,Ama Test
Test School,institution,Delivered,,,,
Test Boat,partner,Identified,,,,
Test Charity,charity,,,,,
```

## A. Leads

### A1. Add one · 3 min · sysadmin
**Steps:**
1. Open **System → Sales → Pipeline** and tap **Add a lead**.
2. Name `Test Telecom`, value `8,500.50`, next step `Send the offer`, on yesterday. Tap **Add**.

**Expected:** **Test Telecom added**. Its card is under **Found** with **GH₵8,500.50**, your name, **Send the offer** and **Late for 1 day:** with yesterday's day in red. A red **1 overdue** button is beside the filters.

### A2. The same one twice · 2 min · sysadmin
**Steps:**
1. Add `TEST TELECOM` as a company. Then add it as a sponsor.

**Expected:** The first says **TEST TELECOM is already in the pipeline.** The second is added.

### A3. A day with no step · 1 min · sysadmin
**Steps:**
1. Add `Test Nothing` with a day and no next step.

**Expected:** **Not added**, **Say what happens on that day.**

### A4. Move it, on a phone · 3 min · sysadmin
**Steps:**
1. On a phone, open the pipeline. Swipe the board sideways.
2. On Test Telecom's card choose **Approached**.

**Expected:** One column fills most of the screen at a time, and nothing else runs off the side. **Test Telecom: Approached**, and the card is in that column.

### A5. The list and the filters · 4 min · sysadmin
**Steps:**
1. Tap **List**. Choose **Overdue**. Then choose **Nobody** as the owner. Reload the page. Tap **Clear**.

**Expected:** Overdue shows only leads whose day has passed. With Nobody it says **No lead matches these filters.** if every lead has an owner. The reload keeps both filters. Clear shows everyone, still as a list.

### A6. Two people, one lead · 3 min · sysadmin
**Steps:**
1. Open Test Telecom in two windows. In the first, change the source to `An event` and save. In the second, without reloading, change the value to `9,000` and save.

**Expected:** Both are kept: reload and see **An event** and **9,000**.

### A7. A host can't see it · 3 min · sysadmin
**Steps:**
1. Signed in as a host's owner who isn't a sys-admin, open `/admin/82brands/system/pipeline`. Look at the host's own menu.

**Expected:** The page isn't found, and nothing in the menu names the pipeline.

## B. The CSV

### B1. Read before it is saved · 3 min · sysadmin
**Steps:**
1. **Import CSV** and choose `leads.csv` from section 0.

**Expected:** **2 to add**: Test Bank (Company, Found, GH₵12,000.00, next 2027-02-12) and Test School (Institution, Won). **2 skipped**: row 4, Test Boat: a partner to sign, not a lead; row 5, Test Charity: its kind "charity" isn't one of company, institution, organiser, sponsor. Close the window: nothing was added.

### B2. Add them, then again · 3 min · sysadmin
**Steps:**
1. Choose the file again and tap **Add 2**. Open Test School. Then import the same file once more.

**Expected:** **2 leads added**, **2 skipped**. Test School's notes say **In the tracker: Delivered**. The second time says **Nothing to add** and Add can't be tapped; Test Bank and Test School are **already in the pipeline**.

## C. Quotes

### C1. Link a request · 4 min · sysadmin
**Steps:**
1. Open Test Bank and tap **Link a quote**. Choose the request from section 0. Under **They first asked** give a time two hours before you made it. Tap **Link it**.

**Expected:** The list names requests by code, day, people and host, never the guest. The quote shows **Waiting 2 hours for its quote** and the time you gave.

### C2. Later than the booking · 1 min · sysadmin
**Steps:**
1. Tap **Change** and give a time after you made the request, but before now.

**Expected:** **Not linked**, **The booking was already here by then: give the time they first asked, or leave it.**

### C3. Quote it, twice · 5 min · sysadmin
**Steps:**
1. Open the booking from the lead, price its stops and send the quote. Wait a minute and reload the lead. Then change a price and send the quote again, and reload the lead after another minute.

**Expected:** The lead is **Quoted**, and the quote says **Quoted in 2 hours** (or a little more). The second quote changes the total but not that time. At the top of the pipeline the time from a request to its quote is no longer **None yet**.

### C4. One lead only · 2 min · sysadmin
**Steps:**
1. On Test Telecom, link the same code by typing it.

**Expected:** It says the code is linked to **Test Bank**, and to take it off there first.

## D. Won

### D1. A company won · 6 min · sysadmin
**Steps:**
1. On the board move Test Bank to **Won**. Choose **Senchi Retreat**, give the TIN `C0012345678` and tap **Make it a Company**.
2. In the rate card choose **Island cruise on the Volta**, type a price of `1`, then one above the lowest it names. Give a reason and save.

**Expected:** Nothing is won until you tap **Make it a Company**. At GH₵1 it says **At least** the lowest price **or it loses money**, and Save can't be tapped. Then **Rate card saved**. The lead shows the Company, linked to its page at Senchi Retreat, and the card's days.

### D2. One the host has already · 3 min · sysadmin
**Steps:**
1. Add an institution named `Test Bank` and move it to **Won** at Senchi Retreat.

**Expected:** **Test Bank is already a company here.** with **Link to that company**. Tapping it links the lead, and no second company appears in Senchi's **Companies**.

### D3. Only won · 2 min · sysadmin
**Steps:**
1. Move Test Telecom to **Won** and tap **Only mark it won**. Open it.

**Expected:** It is **Won**, and its Company card says it isn't a Company yet, with **Make it a Company**.

### D4. A sponsor · 1 min · sysadmin
**Steps:**
1. Move the sponsor from A2 to **Won**.

**Expected:** It moves at once; nothing asks about a Company.

## E. The settings

### E1. Leave the stage alone · 4 min · sysadmin
**Steps:**
1. At the bottom of the pipeline set **When a linked quote is sent** to **Leave its stage alone**, with the reason `Test`. Link another request to Test School, moved to **Talking** first, and quote it. Put the setting back.

**Expected:** Saving asks for the reason. After a minute the quote has its time and the lead is still **Talking**. The setting's history shows both changes with who and why.
