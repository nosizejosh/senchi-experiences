# Senchi test plan: activity

Tests for what happened and who did it (#989, D402, D403, D425, D426). Expected results were worked out by running the code: `scripts/activity-check.mjs` and `tests/unit/activity/activity.test.ts` against the production build (26 Dec 2026). Run them on staging. Report failures by number (A2).

## 0. Test data

### 0. A booking with a story · 10 min · sysadmin
**Steps:**
1. On a phone, plan `/plan/anniversary-or-birthday` for 2 people with a stop that a partner confirms, and pay the deposit with Paystack's test card. Use the name `Yaa Test` and your own number and email. Write down the booking code.
2. As that partner's owner, answer **Yes** on the partner's Home.
3. As the host, open the booking and tap **Email their booking**.
4. Give testers the code.

## A. A booking's history

### A1. The story, newest first · 4 min · backoffice
**Steps:**
1. Open the booking from **Bookings** and find **History**.

**Expected:** Days as headings, the newest first, and in each the newest line first. From the bottom up: **Booked**, **Checkout opened** by the guest with the deposit's amount, **Payment received** with the same amount, **Now: Waiting on a partner**, **Partner asked**, **Partner said yes** and **Confirmed**, then **Sent to the guest** by the person who sent it. Once someone opens the page, **Guest's details opened** by them is there too, once an hour at most. **Receipt for a payment** is there too, just after the payment. While messages aren't live, a receipt says **Held, not sent**.

### A2. Who did it · 2 min · backoffice
**Steps:**
1. Read who did **Checkout opened**, **Partner said yes** and **Sent to the guest**.

**Expected:** "by the guest", never the guest's name; the partner's business name, never its person's; the name of the person in your team.

### A3. One kind at a time · 2 min · backoffice
**Steps:**
1. Tap **Money**, then **Money** again. Tap **Partners**, then **All**.

**Expected:** **Money** shows only money lines, as many as its number says. Tapping it again shows everything. **Partners** shows the ask and the answer. **All** shows everything, and its number is the count of all lines.

### A4. What a payment belongs to · 2 min · backoffice
**Steps:**
1. Under **Payment received** tap **What it belongs to**.

**Expected:** **Payment** is the booking code and a number (like SNCH-7KQ2MD-1), the same as under **Money** on the right. Under it, **Job** and **Job run**: the job is `payments.event`, with a **Paystack notice** above it, or `payments.verify` with none when the site's own check got there first.

### A5. A note · 2 min · backoffice
**Steps:**
1. Type a note under the history and tap **Add note**.

**Expected:** **Note** is the first line, by you, with your words. **Notes** has one more.

### A6. On a phone · 3 min · backoffice
**Steps:**
1. Open the same booking on a phone and scroll through the history. Open **What it belongs to** on a line.

**Expected:** Nothing runs off the side. Amounts stay on the right of their line, and the long ids wrap inside their box.

### A7. An older booking · 2 min · sysadmin
**Steps:**
1. Open a booking made before 27 December 2026.

**Expected:** Its history is still there, each step once. Its older lines have no **What it belongs to**.

## B. A host's activity

### B1. What happened in the business · 4 min · backoffice
**Steps:**
1. As an owner or admin of the host, open **Settings → Activity**.
2. Find the lines of the booking from section 0.

**Expected:** Days as headings, the newest first. The booking has **Booked**, **Checkout opened** and **Payment received** with its amount, **Partner asked**, **Partner said yes** and **Sent to the guest**. The guest is "the guest", the partner's yes is by the partner's business, and the message by the person who sent it. Tapping the code opens the booking.

### B2. Find one booking · 3 min · backoffice
**Steps:**
1. Type the booking's code in **Search** in small letters and press Enter. Then only the part after the dash.
2. Type `zzz` and press Enter.

**Expected:** Both times only that booking's lines. `zzz` says **Nothing matches these filters.** with **Clear them**, which shows everything again.

### B3. By kind, person and days · 4 min · backoffice
**Steps:**
1. Tap **Money**. Tap it again.
2. In **Who** choose yourself. Then **Partners**. Then **The site**.
3. Choose **Anyone**, and set **From** and **To** both to yesterday.
4. Reload the page.

**Expected:** Only money lines, then everything. Only lines by you; only lines by partners' businesses; only lines by **The site**. Then only yesterday's lines, or **Nothing matches these filters.** The reload keeps the days.

### B4. A price and a description · 4 min · sysadmin
**Steps:**
1. In **Catalogue** open a flat, change its weekend rate and its description, give the reason `Test`, and save.
2. Open **Settings → Activity** and tap **Products**. Put the price and description back afterwards.

**Expected:** **Product changed** with the flat's name, `weekend rate:` the old one → the new one, `weekend guest price:` the old one → the new one, and `description changed`, without the words of either and without your reason. Fields you didn't touch aren't there.

### B5. The team · 5 min · backoffice
**Steps:**
1. As the host's owner, invite someone in **Settings → Members**. Once they accept, change their role to Admin, then remove them.
2. Open **Settings → Activity** and tap **Settings and team**. Open **Who**.

**Expected:** From the bottom: **Invited someone** (as member, no email address), **Joined the team** by them, **Role changed** member → admin with their name, **Left the team** with their name, by you. Their name is still in **Who**.

### B6. The file · 4 min · backoffice
**Steps:**
1. Search for the booking's code and tap **Download CSV**. Open it in Excel.
2. Clear the search and tap **Who looked**.
3. Sign in as a member who isn't an owner or admin and open the page.

**Expected:** One row for each line on the page, with Day, Time, Kind, What happened, Outcome, Who, About and Details, and GH₵ read right. **Activity downloaded** is there, by you, with the number of lines. The member sees the lines and no **Download CSV**.

### B7. On a phone · 3 min · backoffice
**Steps:**
1. Open the page on a phone, use a filter, and scroll to **Show older** if it is there.

**Expected:** Nothing runs off the side. Who and what each line is about sit under it. **Show older** adds lines below, none twice.

## C. A partner's activity

### C1. Only their own · 5 min · backoffice
**Steps:**
1. As the owner of the partner from section 0, open **Settings → Activity**.

**Expected:** **The host asked for a stop** and **Said yes**, with the stop's name and the booking's code; the yes is by your own name. Nothing says what the guest paid, what the host charges, a refund, a message to the guest, or another partner. The code isn't a link.

### C2. A payout and closed days · 5 min · backoffice
**Steps:**
1. Close two days in a row for one of your products under **Your experiences**.
2. Ask the host to mark a payout to you as paid. Open **Settings → Activity** and tap **Payouts**, then **Products**.

**Expected:** **Payout sent to you** with its code and amount, by **the host**, never a person's name (or by **82Brands** when their staff did it). Under **Products**, **Dates closed** with the first and last day and the product's name, by you.

### C3. Not the host's · 2 min · backoffice
**Steps:**
1. Still as the partner, change your business's part of the page's address to the host's (`/admin/senchi/settings/activity`).

**Expected:** None of the host's activity is shown.

## D. Who looked, and the log itself

### D1. Opening a guest's details · 4 min · backoffice
**Steps:**
1. As an owner or admin of the host, open the booking from section 0, go back, and open it again.
2. Open **Guests**. Then **Settings → Activity** and tap **Who looked**.

**Expected:** **Guest's details opened** once, by you, with the booking's code, and **List of guests read** once. The booking's own **History** has **Guest's details opened** too. No guest's name or number is on any line.

### D2. A download is always a line · 4 min · backoffice
**Steps:**
1. In **Payouts** download a partner's statement twice. In **Reports** press **CSV**.
2. Open **Settings → Activity** and tap **Who looked**.

**Expected:** **Statement downloaded** twice, with the partner's name and the month, and **Report downloaded** once with the first and last month. Reading Reports without downloading leaves no line.

### D3. A partner's own file · 3 min · backoffice
**Steps:**
1. As a partner's owner, open a file under **Files**. Then open **Settings → Activity** and tap **Who looked**.

**Expected:** **File opened** by your name. The file's name isn't there. The host doesn't see it in its own activity.

### D4. The log is as it was written · 3 min · sysadmin
**Steps:**
1. Open **System → Activity** and choose **The log itself**.
2. Press **Check every day now**.

**Expected:** **Yes.** with how many events, from which day to yesterday, and when it was last checked. On the first day after the release it says **No day has been sealed yet**. The button says **Every day is as it was written** and the time changes.

### D5. How long it is kept · 5 min · sysadmin
**Steps:**
1. On the same page, under **How long activity is kept**, type `60` for Money and leave the field.
2. Type `96`, press **Review and save**, give the reason `Test` and save. Put `84` back the same way.

**Expected:** 60 becomes 72, the least there is. The review says 84 months → 96 months, and that what is there keeps its period. **History** then has both saves with your reason. Without two-step sign-in, saving is refused.

## E. System → Activity

### E1. A booking's whole story · 4 min · sysadmin
**Steps:**
1. Open **System → Activity**. In **Pull the story of** type the code of the booking from section 0 in small letters, with the word `booking` in front, and press Enter.

**Expected:** Only that booking's lines, newest first. The partner's yes says the person's name with the business in brackets, staff by name, and the guest as "the guest". The code opens the booking.

### E2. From a payment, and from Paystack's number · 5 min · sysadmin
**Steps:**
1. Under **Payment received** tap **What it belongs to**, then the payment.
2. Clear the filters. Copy the transaction's number from Paystack's dashboard and pull its story.

**Expected:** Both show the same lines: **Terms agreed**, **Checkout opened**, **Payment received**, **Now: Waiting on a partner**, and any refund. No other booking's line is there.

### E3. Narrow it · 4 min · sysadmin
**Steps:**
1. Clear the filters. Choose a business, then **Failed** under **Outcome**, then **Only 82Brands** under **Seen by**. Reload the page.
2. Type `zzz` in the search.

**Expected:** Each choice leaves fewer lines, all of that kind, and the reload keeps them. `zzz` says **Nothing matches.** with **Clear the filters**.

### E4. Download it · 5 min · sysadmin
**Steps:**
1. Pull the booking's story again and press **Download CSV**. Try to download with an empty box.
2. Give the reason `Test of the download` and download. Open the file in Excel.
3. Clear the filters and search for `activity.exported`.

**Expected:** The button waits for a reason. Without two-step sign-in it is refused and says where to turn it on. The file has the lines on the page, with Host, Partner, Who, Booking and Keys, and GH₵ read right. **Activity downloaded** is there, by you, with **Why: Test of the download**, and is marked **Only 82Brands**.

### E5. Not for anyone else · 2 min · backoffice
**Steps:**
1. As a host's owner who isn't a sys-admin, open `/admin/82brands/system/activity`.

**Expected:** The page isn't shown.

### E6. When something jumps · 6 min · sysadmin
**Steps:**
1. Under **The log itself**, in **When to tell us something jumped**, set **Failed sign-ins** to 3 (it is told at 3 or at three usual days, whichever is more) and save with the reason `Test`.
2. In a private window, sign in with a wrong password three times. Wait until 20 minutes past the next hour.
3. Put the setting back to 20.

**Expected:** One email to the attention addresses: **More failed sign-ins than usual**, with how many that day and how many is usual. Its link opens on those lines, each **Failed**. No second email about the same day.

### E7. On a phone · 3 min · sysadmin
**Steps:**
1. Open the page on a phone, pull a story and open **What it belongs to**.

**Expected:** Nothing runs off the side. Who and what each line is about sit under it, and the long ids wrap.

## F. One log

### F1. The reasons in a booking's history · 5 min · backoffice
**Steps:**
1. On the booking from section 0, change the date to a day later and give the reason `Rain in the forecast, call 0240000012`.
2. Open **History**.

**Expected:** The change says why, with **[number]** where the phone number was. The lines from before are as they were.

### F2. Two messages in a row · 4 min · backoffice
**Steps:**
1. On the same booking tap **Email their booking**, then **Send**, and at once do both again.
2. Wait two minutes and send it once more.

**Expected:** The first says it was sent (or held). The second says it was sent less than 2 minutes ago. The third is sent. **History** has two lines, not three.

### F3. A stop taken off · 4 min · backoffice
**Steps:**
1. On a quote that wasn't sent yet, add a stop of your own called `Bonfire`, save, take it off and save again.
2. Open **History**.

**Expected:** One line for the stop added and one for the stop removed, each with **about: Bonfire**.

### F4. The old log · 2 min · sysadmin
**Steps:**
1. Open **System → Audit log**. Save any setting in System with a reason, then reload the page.

**Expected:** A note says it is the old log, with **Open Activity**. The setting you saved isn't in it. It is in Activity, with **Why** and what you typed.

### F5. A partner's bookings, moved and cancelled · 6 min · backoffice
**Steps:**
1. As the host, move a paid booking with a partner's stop to the next day, then cancel it.
2. As that partner's owner, open **Settings → Activity**.
3. As the host, open **Settings → Activity** and search the booking's code.

**Expected:** The partner sees **A booking you are on moved to another day** with both days, and **A booking you were on was cancelled**, with the code, and no reason or amount. The host sees the move and the cancellation once each.

### F6. An experience taken back · 3 min · backoffice
**Steps:**
1. As a partner, send the host an experience, then take it back.
2. Open **Settings → Activity** as the partner, then as the host.

**Expected:** The partner reads **Taken back from the host**, by its own person's name. The host reads **Taken back by the partner**, by the partner's name. Both name the experience.
