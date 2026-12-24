# Senchi test plan: guides and creators

A guide, cook or maker applies, writes an experience, a host takes it on, a guest books it and they're paid (#138, D292). Run on staging with `NUXT_TENANT_SIGNUP_ENABLED=true`. The amounts were worked out by running the code (`scripts/creator-check.mjs`).

## 0. Test data

| What | Value |
| --- | --- |
| Guide | an email you can open, on staging's allowlist, with no account yet |
| Business | **Test Ridge Walks** |
| Experience | **Sunrise ridge walk**: "Walk up to the ridge with me for the sunrise, then breakfast my aunt cooks." |
| Its answers | Experience, per person, **GH₵200**, 2.5 hours, 2 to 8 guests, 24 hours' notice, every day at 06:00, 8 places, meets at The lorry park at Atimpoku |

### 0. Open sign-up · 5 min · sysadmin
**Steps:** In Railway, on staging only, set `NUXT_TENANT_SIGNUP_ENABLED=true`. Turn on two-step sign-in for yourself. Set the switch back to `false` when the round ends.

## A. Applying as a guide

### A1. Say what you'll sell · 6 min · backoffice
**Steps:** Sign up as Test Ridge Walks (host sign-up A1 to A3). In **Your application**, choose **What I guide, cook or make**.

**Expected:** The next question becomes "What do you guide, cook or make?", and the licence question says tour guides need one.

### A2. Approve it with a host · 4 min · sysadmin
**Steps:** Send the application. In System → Organisations, **Approve** it.

**Expected:** The box is titled **Make them a partner?** and asks for the host they'll work with and what they are. **Approve** stays grey until a host is chosen and all three checks are ticked.

### A3. A partner, not a host · 3 min · backoffice
**Steps:** As the guide, reload Home.

**Expected:** Home says **You're a partner. Start here** with three steps. The menu has **Your experiences**, Trips and Your money, and no Catalogue, Bookings or Payouts.

## B. Writing an experience

### B1. Send it empty · 2 min · backoffice
**Steps:** **Your experiences** → **Write a new one** → **Send to your host**.

**Expected:** It isn't sent. Each empty answer has its own message, "9 answers need another look above." shows, and so does "Tick this before you send it."

### B2. Save half and come back · 3 min · backoffice
**Steps:** Fill in the name and what guests do. **Save for later**, then open **Your experiences**.

**Expected:** It's under **What you're writing**, marked **New** and **Not sent yet**. Opening it shows both answers.

### B3. A time that isn't one · 2 min · backoffice
**Steps:** Type `6 o'clock` as the start time and save.

**Expected:** A message says it isn't a time and to write it like 09:30.

### B4. Send it · 5 min · backoffice
**Steps:** Fill in the rest from the table, tick that it's right, and send it.

**Expected:** **With your host**. Nothing can be changed. There's a **Take it back** button.

### B5. Take it back and send again · 3 min · backoffice
**Steps:** **Take it back**, change the description, send it again.

**Expected:** It goes to **Not sent yet**, can be changed, and is **With your host** again after sending.

### B6. On a phone · 4 min · backoffice
**Steps:** Open the experience on a phone (390 wide).

**Expected:** Every box fits, nothing overlaps, and the page doesn't scroll sideways.

## C. The host takes it on

### C1. Read it · 4 min · backoffice
**Steps:** As Senchi Retreat's owner, open Catalogue → **From partners**.

**Expected:** The tab shows (1). Every answer is there in words, "Every day at 06:00, 8 places each time", and "Guests would pay **GH₵235 a person**" with the 15% markup and Paystack's 1.95%.

### C2. Send it back · 3 min · backoffice
**Steps:** **Send back** with the note "Say what happens if it rains, please."

**Expected:** It leaves the list. The guide's page says **Needs a change** and shows the note under Senchi Retreat's name. The guide is emailed.

### C3. Take it on · 4 min · backoffice
**Steps:** As the guide, change it and send it again. As the host, **Take it on**.

**Expected:** You land on a new draft product with the guide's price, words, days and times. **This rate is an estimate** is off and the rate in writing is ticked.

### C4. Not on sale yet · 3 min · backoffice
**Steps:** Try to publish it.

**Expected:** It's refused, and says it isn't yet tested in person and the partner's terms aren't on file. The guide sees it under **With your host** as **Getting ready**.

### C5. Publish it · 4 min · backoffice
**Steps:** Tick tested and terms on file, save, and publish.

**Expected:** Its guest page shows at GH₵235 a person. The guide sees **On sale**.

## D. A change to one on sale

### D1. Change the price · 5 min · backoffice
**Steps:** As the guide, **Change it**, set GH₵250, and send it.

**Expected:** There are no days or times on the form, and it says guests keep seeing it as it is. The guest page still says GH₵235.

### D2. Nothing changed · 2 min · backoffice
**Steps:** Take it back, put the price back to GH₵200, and send it.

**Expected:** "You haven't changed anything yet".

### D3. The host's own edit is kept · 5 min · backoffice
**Steps:** As the guide, set GH₵250 and send it. As the host, change the product's description in Catalogue. Then open **From partners**.

**Expected:** Only the price is listed: "Now: GH₵200 per person", "Would be: GH₵250 per person". After **Take it on**, the guest page has the new price and the host's description.

## E. Booked and paid

### E1. Ask, answer, pay · 10 min · sysadmin
**Steps:** Book it for 2 guests and pay. As the guide, answer yes on Home. After the day, build the payout list (payouts A1).

**Expected:** The guide is asked with no guest's name. Its payout has 2 at the price when the guest booked: **GH₵400** if that was GH₵200, before any withholding tax. The guide sees it under **Your money**.
