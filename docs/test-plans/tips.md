# Senchi test plan: tips

Tests for places people tell us of by WhatsApp: what we ask, what we answer, what a tip earns and when it waits (#1110, D507 to D509). Expected results were worked out by running the production build (`scripts/tips-check.mjs`, 31 Dec 2026). Run them on staging, as a sys-admin with two-step sign-in. Report failures by number (A2, B1).

## 0. Test data

### 0. WhatsApp, two phones and the switch · 10 min · sysadmin
**Steps:**
1. WhatsApp is on (WhatsApp test plan, 0), and **your own phone** and **a second phone** are on the list of numbers staging may write to.
2. **System → Tips** says **Tips are off**. From your own phone write `TIP Test Loom House` to our WhatsApp number: it is an ordinary chat, and nothing shows in Tips.
3. At the foot of the page switch on **Take tips on WhatsApp**, with a reason, and save. The banner goes.

## A. Sending one

### A1. How it works · 2 min · sysadmin
**Steps:**
1. From your own phone write `TIP`.

**Expected:** how to send one, and "GHS 20 if it is new to us, GHS 50 when guests can book it, GHS 100 after its first booking". Nothing is added to System → Tips.

### A2. A whole tip · 5 min · sysadmin
**Steps:**
1. Write `TIP Test Loom House, she is a widow at house 12. 024 000 0616`.
2. Tap **Choose** and then **Craft**.
3. Send a photo of a room, then share a location.
4. Look at System → Tips.

**Expected:** 1: We've written down "Test Loom House", and what is it? 2: "Where is it?" 3: "That's all we need for "Test Loom House". We'll tell you what we find within 7 days." 4: it waits, "Craft", "With a pin, a photo, a phone number", 0 days. The widow and the house number are nowhere, and the phone isn't on the list. In **System → Atlas** it is **Heard of**.

### A3. With no pin and no number · 3 min · sysadmin
**Steps:**
1. Write `TIP Test Rock Pool`, choose **Nature**, then answer `DONE` twice.

**Expected:** each DONE goes on to the next question, then "That's all we need". In System → Tips it says "With only its name".

### A4. A question about tipping · 1 min · sysadmin
**Steps:**
1. Write `Tip the driver?`

**Expected:** an ordinary chat answers, as it would with tips off.

### A5. Where they stand, and a name · 3 min · sysadmin
**Steps:**
1. Write `MY TIPS`.
2. Write `FOUND BY Ama K.` Then `MY TIPS` again. Then `FOUND BY NOBODY`.

**Expected:** 1: both, each "we're checking it". 2: "Places you found will say "Found by Ama K"", then the list ends with it, then "Your name is on none of them."

## B. Answering

### B1. Its number, and what to say first · 3 min · sysadmin
**Steps:**
1. Open Test Loom House. Tap **Show contact**.
2. Look in **System → Activity**.

**Expected:** 1: the number, and under it "We heard of you from somebody who knows …. They gave us your business's name, a photo of it and how to find you." 2: a line says you opened it, without the number.

### B2. New to us · 4 min · sysadmin
**Steps:**
1. Choose **New to us**, tick **I spoke to them**, press **Give this answer** and confirm.
2. Look at your phone. Write `MY TIPS`.

**Expected:** 1: **What it earned** says "New to us: GH₵20" and "Trip credit". **How we heard of them** says they were told today. In the atlas it has its pin and is **Verified**. 2: one message that it is new to us and you've earned GHS 20, one text with a trip credit of GH₵20, and MY TIPS has the credit with its link.

### B3. An answer that stands · 1 min · sysadmin
**Steps:**
1. Open Test Loom House again.

**Expected:** there is no answer to change: something was given for it.

### B4. One we knew · 4 min · sysadmin
**Steps:**
1. Write `TIP Test Loom Hause`, choose **Craft**, and answer DONE twice. Open it.
2. Beside Test Loom House press **It is this one**, then give the answer.

**Expected:** 1: Test Loom House is under **It might be one of these**. 2: nothing is earned. Your phone hears that we knew it already. The atlas has one Test Loom House, with two reports.

### B5. Not there, then put right · 4 min · sysadmin
**Steps:**
1. Answer Test Rock Pool **Not there, or made up**. Look in the atlas.
2. Open it again, choose **New to us** and give that.

**Expected:** 1: it has left the atlas. 2: it is back. Its GH₵20 **waits: too many of their tips were bad**, since one of your three is.

### B6. Their own business · 3 min · sysadmin
**Steps:**
1. From the second phone write `TIP Test Canoes` and its own number, and choose **On the water**. Open it.
2. Give **New to us**.
3. Give **Their own business**.

**Expected:** 1: **This looks like their own business**. 2: refused: the number on it is their own. 3: it stays in the atlas and earns nothing.

### B7. A partner who brings another · 8 min · sysadmin
**Steps:**
1. Read the settings at the foot of **System → Tips**, then those of **System → Scouts' pay**. Leave scouts' pay off.
2. In Scouts' pay set **For each verified partner** to GH₵90, with a reason.
3. From a phone whose number is on a partner's page in Catalogue, write `TIP Test Bead House`, choose **Craft** and answer DONE twice. Give it **New to us**.
4. In **System → Atlas** put it together with a scout's pack that waits in **Packs to check**, and pass that pack's call.
5. Open the tip again within the hour. Set the fee back to GH₵80 and open it once more.

**Expected:** 1: only Scouts' pay has an amount for a verified partner. Tips' own words say that a partner who brings another earns it. 3: nothing is earned. 5: GH₵90 of trip credit, and still GH₵90 after the fee changed.

## C. What waits

### C1. The month's most · 4 min · sysadmin
**Steps:**
1. In **System → Rules**, R25, set bad tips to 100%. In Tips' settings set **All rewards in a month, at most** to the sum under **Given this month**, plus GH₵10.
2. Wait for the next hour's 41st minute, or answer another tip.

**Expected:** Test Rock Pool's reward now says "This month's rewards are used up". It isn't given in part. Set the month back to GH₵600: it goes at the next look.

### C2. Late · 2 min · sysadmin
**Steps:**
1. In **System → Rules**, R24, set 1 day. Look at a tip sent two days ago or more.

**Expected:** it is first, and says **Late**. Set R24 back to 7.

### C3. Told that it is late · 5 min · sysadmin
**Steps:**
1. On staging only, in the daytime, over three days. In **System → Rules**, R24, set 1 day. Then from your own phone send `TIP Test Slow Stew` and `TIP Test Slow Soup`, a kind for each, and DONE until it says "within 1 day".
2. Two days later look at your phone. **Say when our answer is late**, in Tips' settings, is off.
3. Switch it on, and wait for the next hour's 41st minute. Do it once before Meta has approved **tip_late** (System → Reminders) and once after.
4. Wait another hour. Then answer both **Not there, or made up**, and set R24 back to 7 and the switch back to **Off**.

**Expected:** 2: both say **Late** in System → Tips, and your phone has heard nothing. 3: before Meta's approval, nothing, by text either. After it, one WhatsApp message: that we're still looking at Test Slow Stew "and 1 more you told us of that day", and nothing about a reward. 4: no second one. Each answer then comes as its own message.

## D. Cash, and forgetting

### D1. Cash is off · 3 min · sysadmin
**Steps:**
1. Look at **Who sent them**.
2. Switch on **Rewards in cash** and look again. Switch it off.

**Expected:** 1: nobody can be set to cash. 2: each has a choice between trip credit and the names in Affiliates, and no scout's name that isn't there too. Off, the choice goes. Leave it off: it waits for the accountant.

### D2. Forget a spotter · 4 min · sysadmin
**Steps:**
1. In **System → Guests and data** find the second phone's number, download the copy, then forget it.

**Expected:** it is found with 1 tip, and the copy names Test Canoes. After that Tips says **Forgotten spotter**, the tip stays, and `MY TIPS` from that phone says it hasn't sent one.

### D3. Put it back · 2 min · sysadmin
**Steps:**
1. Switch tips off. Set R25 back to 15%.

**Expected:** the page says **Tips are off**. TIP is an ordinary chat again.

### D4. What was paid for tips, on a statement · 8 min · sysadmin
**Steps:**
1. On staging only, with tips on: add yourself in **System → Gift cards and codes → Affiliates**. Switch **Rewards in cash** on and choose your name beside your own phone under **Who sent them**.
2. Send `TIP Test Statement House`, choose **Craft**, answer DONE twice, and give it **New to us**.
3. In **System → Scouts' pay** tap **Build the list now**. In **System → Tips** press **Mark paid** on it with `TEST-4321`.
4. In **System → Scouts' pay**, under **Monthly statement**, choose your name and this month. Open the CSV, then the PDF.
5. Switch **Rewards in cash** and tips off again.

**Expected:** 3: GH₵20 to pay, then paid. 4: your name is on the list with "(affiliate)". Each file has one line, "Tip: Test Statement House. New to us", 20.00, with the payout's code, the day and TEST-4321. **Total paid** is 20.00, the same as the payout.
