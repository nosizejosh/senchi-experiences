# Senchi test plan: Tour organisers

Tests for people who bring their own group (#892, D415 to D418). Expected results were worked out by running the code: `tests/unit/organisers/organisers.test.ts` and `scripts/organiser-check.mjs` against the production build (27 Dec 2026). Run them on staging: the live site keeps organisers off. B needs an email of your own; D needs two phones, or a phone and a private window. Report failures by number (B2, D3).

## 0. Test data

### 0. The switch and an approved organiser · 10 min · sysadmin
**Steps:**
1. In **System → Groups and split payment**, **Tour organisers**, choose **On** with a reason. Self sign-up must be on for new organisers (`NUXT_TENANT_SIGNUP_ENABLED`).
2. Do B1 to B3 yourself with the name `Kofi Test`, then approve it (A2).
3. Signed in as Kofi, plan `/plan/lake-day-out` for a Saturday about five weeks away, 4 people, keep **Guided gorge walk**, and **Plan it together** as `Kofi`. On the plan tap **Let people join**, set **4** places and **Show it on my page** on, then **Open it and send the link**.
4. Give testers Kofi's page (`/o/kofi-test`) and the trip's link.

## A. 82Brands

### A1. Off is nowhere · 2 min · sysadmin
**Steps:**
1. Choose **Off** with a reason. After 15 seconds open `/o/kofi-test`, the trip's link and `/organise` in a private window. Choose **On** again.

**Expected:** `/o/kofi-test`: "Page not found". The trip: "Nobody new can join just now". `/organise`: "Organisers aren't open yet. Come back soon."

### A2. Read and approve · 3 min · sysadmin
**Steps:**
1. In **System → Organisations**, **Applications**, find Kofi's. Tap **Approve**, tick two of the three checks, then the third.

**Expected:** the card shows his photo, line, who he takes out, his licence and a number to ring. **Approve** works only with all three ticked. A message says his page is live; he is under **Tour organisers** and is emailed. He is neither Host nor Partner in the list below.

### A3. Send back · 2 min · sysadmin
**Steps:**
1. On another application tap **Send back** and write "Please use a photo where we can see your face."

**Expected:** at `/organise` that person reads **One thing to change** with your words, and can change and send it again.

### A4. Pause and open again · 4 min · sysadmin
**Steps:**
1. Under **Tour organisers** tap **Pause** on Kofi and write why. Open his page, the trip's link in a private window, and the trip on a phone that joined it.
2. Tap **Open again**.

**Expected:** 1: his page says "This page isn't open just now" and doesn't name him. The trip says "Nobody new can join just now". The phone that joined still shows the plan. He is emailed your words. 2: everything is as before.

### A5. Remove someone who asks · 6 min · sysadmin
**Steps:**
1. With a second organiser of your own (B1 to B3, name `Ama Test`; approve it as in A2), open a trip as in 0, named `Ama goes out`, and join it from a private window as `Efua`.
2. Under **Tour organisers** tap **Pause** on Ama. Tap **Remove their details**, type `ama-test` and tap **Remove for good**.
3. As Efua tap **We can't make it** on the trip, then **Yes, give them up**. Do step 2's removal again. Open `/o/ama-test`, the trip's link, and sign in as Ama.

**Expected:** there is no **Remove their details** before the pause. 2: the button works only with the address typed exactly, and then: "People are still going on a trip of theirs. Remove them once it is over." 3: "Their details are removed", with "Their account is deleted, and 1 trip no longer names them." Her page: "Page not found". The trip opens as "Lake day-out", without her name. Signing in as Ama is refused.

## B. Applying

### B1. Start · 3 min · guest
**Steps:**
1. Open `/organise`, tap **Make an account** and sign up with your own email. Open the link in the email.

**Expected:** you land on **Take people places**, with a form and your page drawn above it.

### B2. Fill it in · 5 min · guest
**Steps:**
1. Type a name, choose a photo of yourself, write a line, pick who you take out, give a number, and answer the licence question.
2. Change the line to "Book at www.example.com", and tap **Save for later**.
3. Put a proper line back, leave the agreement unticked and tap **Send it in**. Tick it and send again.

**Expected:** 1: the page above changes as you type; the photo is cropped square. 2: "Keep your line to 160 letters, with no links or phone numbers." 3: first "Read the organiser agreement and tick that you have.", then **A person is reading it**, with your number.

### B3. Nothing is public yet · 1 min · guest
**Steps:**
1. In a private window open `/o/` with the address your page showed.

**Expected:** "Page not found".

## C. An organiser's page

### C1. Who they are and their trips · 2 min · guest
**Steps:**
1. Open Kofi's page on a phone.

**Expected:** photo, name, line, who he takes out, "… has spoken to them and seen their ID" with the site's name, and a ticket for the trip: the date, "4 places left · join by …" seven days before it, and GH₵235 a person. No phone number or email.

### C2. A ticket opens the trip · 2 min · guest
**Steps:**
1. Tap the ticket.

**Expected:** the trip's day, "4 of 4 left", the walk with its time and "Where to meet shows once you join". Nothing says who is going.

## D. Joining

### D1. Take two places · 4 min · guest
**Steps:**
1. Tap **Join**, then **+** once. Tap **Take 2 places**.
2. Give your first name, your number and `Kojo`. Leave the tick empty. Tap **Send me a code** and type the code.

**Expected:** 1: two seats fill on the bus, "2 places left after yours", the steering wheel on the left. 2: **You're in**, "You and Kojo have 2 places", and where to meet now shows. Nothing was paid.

### D2. Full · 3 min · guest
**Steps:**
1. On a second phone take the other 2 places. Open the link in a private window.

**Expected:** "All 4 places are taken" and "If someone drops out before …, their place opens here again."

### D3. Back in on another phone · 3 min · guest
**Steps:**
1. In the private window tap **I'm already in** and give the first phone's name, number and code.

**Expected:** the plan opens there, and the first phone no longer acts as you.

### D4. Your number is yours · 3 min · guest
**Steps:**
1. On the plan tick **… can have my number**. Ask Kofi to open **Places, last day and numbers**, **Show the numbers**. Untick it, and ask him to look again.

**Expected:** he sees your first name and number, then "Nobody has ticked that you can have theirs yet."

### D5. We can't make it · 2 min · guest
**Steps:**
1. Tap **We can't make it**, then **Yes, give them up**.

**Expected:** the page is the one a stranger sees, with your places free again, the ones for the people you brought too.

## E. The organiser's phone

### E1. Open a trip · 4 min · guest
**Steps:**
1. Signed in as an approved organiser, open `/organise` once, then plan a day for 24 people.
2. **Plan it together**, then **Let people join**. Try **3** places after someone has joined with 4 people.

3. Turn **Open to join** off and save.

**Expected:** 1: the planner goes up to 40, where a guest's stops at 10. 2: places can't go below the people who are in; the plan's group size is the places. 3: the plan now says 4 people, the ones who are in.

### E2. Your trips · 2 min · guest
**Steps:**
1. Open `/organise`.

**Expected:** each trip with its date, "2 of 4 in" and whether it is open, full, closed or booked.

### E3. A shared plan keeps its size · 2 min · guest
**Steps:**
1. On a phone that never opened `/organise`, open the 24-person plan as one of its organisers and tap **Change or book**.

**Expected:** the planner shows 24, not 10 (#1064).

## F. Search engines and assistants (#1066)

### F1. An organiser is found · 3 min · guest
**Steps:**
1. Open `/llms.txt`, then `/sitemap.xml`, and look for Kofi's page in each.
2. Open `/api/v1/trips`.

**Expected:** 1: `/llms.txt` has **Group trips to join** with Kofi Test, a link to his page and his line; the sitemap has `/o/kofi-test`. 2: his trip with its day, 4 places, how many are left, the last day to join and `"perPersonPesewas":23500`. No first name of anyone going, no phone number, and nowhere to meet.

### F2. A pause takes him off · 3 min · sysadmin
**Steps:**
1. Pause Kofi (A4). Reload the three pages of F1 in a new private window.
2. Open him again and reload.

**Expected:** 1: none of them has him or his trip; with no other organiser open, `/llms.txt` has no **Group trips to join** and the trips are `[]`. 2: he is back. A search engine or a browser that opened a page before may keep it for 10 minutes.

## G. What an organiser earns

### G1. Before a trip is over · 4 min · guest
**Steps:**
1. As an approved organiser whose trip has been booked and paid for, open `/organise` and tap **What I've earned**.
2. Open that booking's page.

**Expected:** 1: **Still to come** says "1 trip"; the trip has its day, title and booking code, "booked" and **Counts after the trip**, with no amount. 2: under the trip's name, "Organised by" and the organiser, linking to their page.

### G2. After it · 3 min · guest
**Steps:**
1. The day after a trip ends, open **What I've earned**. (Ask Josh to move a test booking's day to last month for this one.)

**Expected:** an amount beside the trip, with **Due** and a Monday; the same amount under **On its way to you**, or under **Saved up for you** while it is below GH₵50. **Statements** has that month as a PDF with booking codes. No guest's name, price or percentage anywhere.

### G3. Paused · 4 min · sysadmin
**Steps:**
1. **Pause** the organiser. Book one more of their open trips (as the person who opened it) while paused. As the organiser open `/organise/earnings`.

**Expected:** "Your page is paused", with the day, and that trips booked before it still pay. The booking made during the pause isn't listed, and still isn't after **Open again**.

### G4. The share is a setting · 4 min · sysadmin
**Steps:**
1. In **System → Groups and split payment**, **Tour organisers**, **An organiser's share of our margin** is typed in hundredths of a percent: change 1,000 (10%) to 1,200 with a reason. Type 6,000 in it. Set it back to 1,000.
2. In **System → Gift cards and codes**, **Affiliates**, open an organiser's row.

**Expected:** 1: saved, and bookings already made keep 10%. 6,000 becomes 5,000, the most it can be (50%). 2: they are marked **tour organiser**; their name and link can't be changed, their own share and payout recipient can.

### G5. Not them, not here · 1 min · guest
**Steps:**
1. Open `/organise/earnings` signed out, then signed in as someone who isn't an organiser.

**Expected:** "Sign in to see it.", then "This is for tour organisers, once their page is live."
