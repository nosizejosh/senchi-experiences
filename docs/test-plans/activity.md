# Senchi test plan: activity

Tests for what happened and who did it (#989, D402). Expected results were worked out by running the code: `scripts/activity-check.mjs` and `tests/unit/activity/activity.test.ts` against the production build (26 Dec 2026). Run them on staging. Report failures by number (A2).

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

**Expected:** Days as headings, the newest first, and in each the newest line first. From the bottom up: **Booked**, **Checkout opened** by the guest with the deposit's amount, **Payment received** with the same amount, **Now: Waiting on a partner**, **Partner asked**, **Partner said yes** and **Confirmed**, then **Sent to the guest** by the person who sent it. **Receipt for a payment** is there too, just after the payment. While messages aren't live, a receipt says **Held, not sent**.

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
