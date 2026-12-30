# Senchi test plan: trip days

Tests for the trip-day board, the duty roster and its calls, and drivers (#1112, D474, D475). Expected results were worked out by running the code: `scripts/trip-days-check.mjs` and `tests/unit/tripdays/trip-days.test.ts` against the production build (30 Dec 2026). Run them on staging. Report failures by number (A2).

## 0. Test data

### 0. Two trips for tomorrow · 15 min · sysadmin
**Steps:**
1. Turn on two-step sign-in in **Settings → Security** if it is off. Put your own number in `NUXT_MESSAGES_ALLOWLIST` on staging if it isn't there.
2. In **Partners**, give a test partner that answers its own bookings your own number, and a login you can use as its owner.
3. Book tomorrow with one of its experiences, as **Ama Test**, and pay. Write down the code: this is **T1**. Don't answer the partner's ask.
4. Book tomorrow with a pick-up that the same partner runs, booked at once, and pay. This is **T2**.
5. Look at **System → Rules → Playbooks**: the four for R26 and R27 are **Off**.

## A. The board

### A1. What tomorrow needs · 3 min · sysadmin
**Steps:**
1. In 82Brands' menu open **Trip days**, then **Tomorrow**.

**Expected:** T1 has an orange edge, **A stop has no yes yet**, and its stop says **No answer yet** with when the answer is due. T2 says **The guest hasn't their driver**, and its pick-up **No driver yet: due with the guest by 08:00 on the day**. Both say **Ama's**, never a surname or a number.

### A2. Ring the guest · 2 min · sysadmin
**Steps:**
1. On T1 tap the phone button, **Ring Ama**.
2. Open **System → Activity** and find T1's code.

**Expected:** The full name and number show. Activity has **Guest's number opened on the trip-day board**, with your name, once, however often you tapped within the hour.

### A3. Ask again · 3 min · sysadmin
**Steps:**
1. On T1's stop tap **Ask again**. Tap it again.

**Expected:** The first says the partner **was asked again**, and the message reaches your phone with the stop, the time to answer by and the code, and nothing about the guest. The second says **They were asked less than 10 minutes ago. Ring them instead, or wait a little.**

### A4. Who could stand in · 2 min · sysadmin
**Steps:**
1. On T1's stop tap **Who could stand in**.

**Expected:** Up to three experiences of the same kind from other partners, each tried in person and with room tomorrow, with the partner's number; or **Nobody we've tried in person has room for this group that day.**

### A5. The partner answers · 2 min · sysadmin
**Steps:**
1. Answer **Yes** for T1 as the partner. Look at the board.

**Expected:** Within half a minute the stop says **Confirmed**, and T1 no longer needs an answer.

### A6. On a phone · 2 min · sysadmin
**Steps:**
1. Open the board on a phone, then **Roster**.

**Expected:** Nothing runs off the side. Every button can be tapped.

## B. Drivers, as the partner

### B1. Who is driving · 4 min · backoffice
**Steps:**
1. Sign in as the owner of a partner that runs pick-ups, with a pick-up booked for tomorrow. Open **Drivers**.
2. Tap **Add the driver**. Give `Kofi Test`, `024 000 0099` and `White Hiace, GR 1234-24`. Save.

**Expected:** The pick-up was **No driver yet**. It turns to **Driver known**, and to **Guest told** once the message has gone (open the page again). The page never shows the guest's name or number. The guest is sent the driver's name, number and car, and the time of the pick-up.

### B2. Another driver · 2 min · backoffice
**Steps:**
1. Tap **Change the driver** and change only the name to `Yaw Test`. Save. Then save the same again.

**Expected:** The guest is sent the new driver once. Saving the same details again sends nothing.

### B3. What isn't taken · 2 min · backoffice
**Steps:**
1. Change the phone to `12`. Save.

**Expected:** **Give the driver's phone number, like 024 123 4567.** Nothing is changed.

### B4. A pick-up some days away · 3 min · backoffice
**Steps:**
1. On a pick-up three days or more away, add a driver.

**Expected:** It says **Driver known**. The guest is sent it at 18:00 the evening before, not now.

### B5. A member · 2 min · backoffice
**Steps:**
1. Sign in as a member, not an owner or admin, of the same partner. Open **Drivers**.

**Expected:** The pick-ups and drivers can be read. There is no **Add the driver** or **Change the driver**.

### B6. The host's own · 3 min · backoffice
**Steps:**
1. Sign in as a host's owner or admin, with a pick-up the host runs itself booked for tomorrow. Open **Drivers** and add one.

**Expected:** Its own pick-ups are there, and those of partners with no login. A partner's that has a login isn't. The guest is sent the driver.

## C. The duty roster

### C1. Set it · 4 min · sysadmin
**Steps:**
1. In **Trip days** open **Roster**. Choose someone under **Add someone**, give a number, then add yourself. Say why and **Save the roster**.

**Expected:** **Roster saved**. The board says **On duty today:** the first name, **then** yours. Only 82Brands' own team can be chosen.

### C2. Somebody on duty · 3 min · sysadmin
**Steps:**
1. Sign in as the first person, who isn't a sys-admin. Open **Trip days**, then **Roster**.

**Expected:** The board opens. The roster shows who is on and their days, with no numbers and nothing to change. They have no **System** in the menu.

### C3. A day of its own · 3 min · sysadmin
**Steps:**
1. In **Roster**, under **Days with their own order**, make yourself first today.
2. Put the day back as usual.

**Expected:** The board names you first today, then the usual order again.

### C4. Taken off · 2 min · sysadmin
**Steps:**
1. Take the first person off and save. As them, open **Trip days**.

**Expected:** The page isn't found, and it is gone from their menu.

## D. Chasing

### D1. Off · 1 min · sysadmin
**Steps:**
1. After 18:00, with T1 not answered and the playbooks off, look at **System → Rules**.

**Expected:** No task about T1, and the partner heard nothing by itself.

### D2. A task at 18:00 · 5 min · sysadmin
**Steps:**
1. Before 17:00, make a new trip like T1 and switch on both of R26's playbooks. Leave the rule at level 1.
2. Look at **System → Rules** just after 18:00, and press **Do it**.

**Expected:** A task **Ask again:** with the stop, day, partner and code. After **Do it** the partner gets one message, and another each hour until it answers, three at most.

### D3. A call at 20:00 · 5 min · sysadmin
**Steps:**
1. Leave it unanswered until 20:00 and do the task **Call whoever is on duty**.
2. Don't tap anything for ten minutes. Then tap **I've got it** on the board.

**Expected:** The first person on the roster gets a message with the stop, who could stand in and a link. Ten minutes later the second gets one. After **I've got it** nobody else is called, and the board says who has it.

### D4. Undo · 2 min · sysadmin
**Steps:**
1. Under **Done, and still in force**, undo the task from D2.

**Expected:** **Nothing more is sent about it. What was sent stays sent.** No message comes at the next hour.
