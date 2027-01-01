# Senchi test plan: groups

Tests for planning together: sharing a plan, joining, votes, comments, suggestions, organisers (#99, D160, D161), who's coming (#100, D176) and paying together (#101, D177 to D179). Run them on staging with two phones. Report failures by number (B2, C5). Expected results were worked out by running the code (`scripts/group-check.mjs` and the production build, 16 Dec 2026), not by hand.

## 0. Test data

### 0. Two phones and the switch · 5 min · sysadmin
**Steps:**
1. Use two phones (or two browsers, one in a private window): **Phone A** is the organiser, **Phone B** a friend.
2. On staging, SMS reaches only numbers on `NUXT_MESSAGES_ALLOWLIST`. Use an allowlisted number on Phone A. For Phone B use a number outside Ghana (for example +44 7700 900123), which joins without a code.
3. Leave `NUXT_GROUP_JOIN_CODE` unset (the code is on).

**Expected:** Phone A's number receives texts from the site; Phone B's number is not a Ghana number.

## A. Sharing a plan

### A1. Plan it together from the planner · 4 min · guest
**Steps:**
1. On Phone A open `/plan/lake-day-out`, pick a date a month ahead and 6 people.
2. Under the day, tap **Plan it together**.
3. Leave **Who can join?** on **Anyone with the link**. Type a first name (Ama) and Phone A's number, tap **Next**.

**Expected:** a sheet asks for a 6-digit code and says it was texted to that number. A text arrives: "123456 is your code to plan a Lake day-out together. It works for 10 minutes." (with your code).

### A2. The code shares the plan · 3 min · guest
**Steps:**
1. Type the code from A1 and tap **Share the plan**.

**Expected:** you land on `/g/<12 letters and digits>`. The top says "You're in as Ama"; the pass says "Planning together · Ama organises", the plan's name, the date and "6 people"; the day shows each stop at its time, as in the planner; the dock shows the total (or "Prices to confirm") and **Change or book**.

### A3. A wrong or old code · 3 min · guest
**Steps:**
1. Repeat A1, type 000000 (or any wrong code) and tap **Share the plan**.
2. Wait 11 minutes after a code arrives and use it.

**Expected:** both times: "That code didn't work. Check the message, or ask for a new code." and nothing is shared. **Change the number, or send a new code** goes back to the first step.

### A4. Invite · 2 min · guest
**Steps:**
1. On the group page tap **Invite**.

**Expected:** the phone's share sheet opens (WhatsApp listed) with "Help plan <name>, <date>: see the day, vote and comment." and the group page's link. On a laptop: "Link copied".

### A5. The link names the town · 3 min · guest
**Steps:**
1. Send the link from A4 to yourself on WhatsApp and wait for its preview.
2. Start a new plan with **Plan it together** from `/plan/funeral-weekend`, and send that link too.

**Expected:** the first preview says "The plan for <day> in Akosombo and Senchi. Vote on the choices and comment." (the cruise, then lunch); the second "The plan for <day> in Senchi. Vote on the choices and comment." Neither says Accra, where only the car starts. If you changed the stops, it names the towns of the ones you kept, and "and more" after two.

## B. A friend joins

### B1. Reading without joining · 2 min · guest
**Steps:**
1. On Phone B open the link from A4.

**Expected:** the whole plan shows: the pass, the day with times and prices, "Who's in · 1", and a box **Join to vote and comment**. Nothing asks for an account. No phone number appears anywhere on the page.

### B2. Joining with a number outside Ghana · 3 min · guest
**Steps:**
1. Tap **Join**, type Kwame and Phone B's number, tap **Next**.

**Expected:** no code is asked for; the sheet closes and the top says "You're in as Kwame". "Who's in" now says 2. On Phone A, within 15 seconds and without reloading, "Who's in · 2".

### B3. A Ghana number the site can't text · 3 min · guest
**Steps:**
1. In a third browser, open the link, tap **Join**, use a Ghana mobile that is not on the allowlist.

**Expected:** "I couldn't send a code just now. Try again in a few minutes." and you don't join.

## C. Questions and votes

### C1. An organiser asks · 4 min · guest
**Steps:**
1. On Phone A tap the cruise on the day.
2. Tap **Ask the group about this**, choose **What time**, tick or type 10:00 and 14:00, tap **Ask the group**.

**Expected:** the sheet shows "The group is choosing: Island cruise on the Volta: what time?" with 10:00, 14:00 and "Either is fine". On the day, the cruise card has a coloured border and both times with their vote counts (0). The page says "1 question open".

### C2. This or that for the friend · 2 min · guest
**Steps:**
1. On Phone B, within 15 seconds, a bar says "1 quick question for you". Tap it.
2. Tap **14:00**.

**Expected:** one full-screen card "This or that · Island cruise on the Volta: what time?" with 10:00, 14:00 and **Either is fine**; after the tap: "Thanks, that's everything" and **See the whole day**. On the day, 14:00 shows Kwame's face and 1, marked **Leading** in the stop's sheet.

### C3. Changing a vote · 2 min · guest
**Steps:**
1. On Phone B tap the cruise, choose 10:00, tap **Vote**.

**Expected:** 10:00 shows 1 and 14:00 shows 0; the button then reads "Your vote is in".

### C4. A member can't ask or settle · 1 min · guest
**Steps:**
1. On Phone B open any stop with no question.

**Expected:** there is no **Ask the group about this** and no **Settle it for the group**; the sheet says the organisers decide.

### C5. Settling · 3 min · guest
**Steps:**
1. On Phone A tap the cruise; under **Settle it for the group** tap **14:00**.

**Expected:** the sheet closes; the cruise shows at 14:00 on the day with no question; "1 question open" goes. On Phone B, the cruise moves to 14:00 within 15 seconds; tapping it shows no vote.

### C6. Keep or skip, and skipping · 3 min · guest
**Steps:**
1. On Phone A ask **Keep it or skip it** about lunch. On Phone B answer **Skip Riverside lunch** in the cards.
2. On Phone A settle **Skip Riverside lunch**.

**Expected:** lunch leaves the day on both phones and the total drops by lunch's price.

## D. Comments and suggestions

### D1. Commenting · 2 min · guest
**Steps:**
1. On Phone B tap a stop, type "Vegetarian, please!" and **Send**.

**Expected:** the comment shows under "Kwame" in the sheet; on the day, the stop says "1 comment" and "Kwame: Vegetarian, please!". Phone A sees it within 15 seconds.

### D2. Taking a comment back · 2 min · guest
**Steps:**
1. On Phone B tap **Take it back** under your comment. Post another; on Phone A tap **Take it back** under it.

**Expected:** each goes from both phones. Phone B sees **Take it back** only under its own comments; Phone A under everyone's.

### D3. Suggesting and adding · 3 min · guest
**Steps:**
1. On Phone B tap **Suggest something** and pick anything listed.
2. On Phone A tap **Add it** on the dashed card "Kwame suggests …".

**Expected:** after 1: "I've passed on …". After 2: it joins the day as a stop, priced, and the dashed card goes. **Not now** instead removes the card and leaves the day as it was.

## E. Organisers, changing, leaving

### E1. Making another organiser · 2 min · guest
**Steps:**
1. On Phone A tap **Who's in**, then **Make organiser** beside Kwame.

**Expected:** Kwame is marked Organiser; on Phone B, **Change or book** appears in the dock and stops offer **Ask the group about this**.

### E2. Changing the plan in the planner · 4 min · guest
**Steps:**
1. On Phone A tap **Change or book**. Change the group size to 8 and move a stop.
2. Tap **Save for the group**.

**Expected:** the planner shows "You're changing the group's plan" and nothing is saved on the phone. After saving you're back on the group page with "8 people" and the stop's new time; Phone B sees both within 15 seconds.

### E3. Two organisers changing at once · 4 min · guest
**Steps:**
1. On both phones tap **Change or book**. On Phone B change something and **Save for the group**.
2. Then on Phone A change something else and **Save for the group**.

**Expected:** Phone A sees "Someone changed the group's plan while you were working on it. Open it again to see their changes." and Phone B's change stays.

### E4. Leaving · 2 min · guest
**Steps:**
1. On Phone B tap **Who's in**, **Leave this plan**, then **Leave**.

**Expected:** before **Leave**, the sheet says "I'll take your name, your number and your comments off this plan." Phone B is back to "Join to vote and comment"; "Who's in" drops by one on both phones; Phone B's comments are gone from both phones, and Phone A's stay (D260).

### E5. Booking from the group · 5 min · guest
**Steps:**
1. On Phone A tap **Change or book**, then **Book** (or **Ask to book**) in the planner's dock.

**Expected:** the usual Book sheet for the group's plan, as in the guest booking plan, section A. Booking takes the plan as saved for the group, and afterwards you're back on the group page to pay it all or split it (section G), not on Paystack.

## F. Who's coming

The list of who's coming, each person's choices and their part of the price (#100, D176). Start a new plan for this section: repeat A1, A2 and B2, so Phone A is Ama, the organiser, Phone B is Kwame, a member who isn't an organiser, and the plan is for 6 with no stop kept for part of the group. Parts ("about GH₵…") show only when every stop on the day is priced; on a day with "Prices to confirm" they don't, and the steps that mention them are passed by checking that no part shows. Expected results were worked out by running the code (`scripts/group-check.mjs` and the production build, 16 Dec 2026).

### F1. I'm coming · 2 min · guest
**Steps:**
1. On Phone A open the group page. Under the pass, a card says **Are you coming?** Tap **I'm coming**.

**Expected:** the card goes. The chip reads **Who's coming · 1 of 6**. Tap it: the sheet lists "Ama (you)" with "about GH₵…" beside it when the day is priced, and "5 places nobody has named yet".

### F2. A friend puts themselves on · 2 min · guest
**Steps:**
1. On Phone B tap **Who's coming**, then **I'm coming**.

**Expected:** Kwame is on the list; the title says "Who's coming · 2 of 6". On Phone A, within 15 seconds and without reloading, the chip says **Who's coming · 2 of 6**. The pass still says 6 people: a name fills a place, it doesn't add one.

### F3. Adding someone without the link · 2 min · guest
**Steps:**
1. On Phone A, in **Who's coming**, type Kofi under **Add someone coming without the link** and tap **Add**.
2. Type a name with digits (Kofi 2) and tap **Add**.

**Expected:** after 1: "Who's coming · 3 of 6", Kofi on the list, "3 places nobody has named yet". After 2: "Give their first name (up to 30 letters)." and nobody is added.

### F4. Skipping a stop · 3 min · guest
**Steps:**
1. On Phone B, in **Who's coming**, tap **Choices** under Kwame and untick the cruise.
2. Close the sheet and look at the day.

**Expected:** under Kwame, "Skips Island cruise on the Volta". On the day, the cruise card says **5 of 6 going**; a per-person cruise's price falls by one person's price, and the dock's total by the same. In **Who's coming** (on a day priced in full), Kwame's "about GH₵…" is lower than Ama's by Ama's share of the cruise: the cruise's price ÷ 5, give or take a pesewa. Phone A sees it within 15 seconds.

### F5. Who may change whom · 2 min · guest
**Steps:**
1. On Phone B open **Who's coming**.
2. On Phone A open **Who's coming**.

**Expected:** Phone B shows **Choices** under Kwame only (not under Ama or Kofi, whom Ama added). Phone A, an organiser, shows **Choices** under everyone.

### F6. A note for the organisers · 3 min · guest
**Steps:**
1. On Phone B, under Kwame's **Choices**, type "Vegetarian" in **A note for the organisers** and tap **Save**.
2. Type "see www.example.com" and tap **Save**; then "call me on 024 412 3456" and tap **Save**.
3. In a private window that hasn't joined, open the plan's link and tap **Who's coming**.

**Expected:** after 1: "Vegetarian" shows in italics under Kwame on Phone B and on Phone A (an organiser). After 2: both times "Keep the note to 200 characters, with no links or phone numbers." and the note stays "Vegetarian". After 3: the names and "Skips …" show, but no notes, no **Choices** and no **Add**; it says "Join the plan to put yourself on the list."

### F7. The planner can't go below the list · 4 min · guest
**Steps:**
1. On Phone A tap **Change or book**.
2. Set the group to 2 people and tap **Save for the group**.
3. Set it to 3 people and tap **Save for the group**.

**Expected:** the planner says "3 people are on the list of who's coming, so the group can't be smaller. How many go on each stop follows their choices." After 2: "3 people are on the list, so the group can't be smaller than that. Take someone off the list first." and nothing is saved. After 3: back on the group page with "3 people"; the cruise says **2 of 3 going**; **Who's coming · 3 of 3** with no unnamed places.

### F8. One more name adds a place · 2 min · guest
**Steps:**
1. On Phone A add Yaw in **Who's coming**.

**Expected:** "Who's coming · 4 of 4"; the pass says 4 people; the total rises by what a fourth person adds (per-person stops by one person each); Phone B sees it within 15 seconds.

### F9. Taking someone off · 2 min · guest
**Steps:**
1. On Phone A tap **Choices** under Yaw, then **Take off the list**.
2. Tap **Take off**.

**Expected:** after 1: "Yaw comes off the list and the group becomes 3. The price follows." After 2: Yaw is gone, "Who's coming · 3 of 3", the pass says 3 people and the total is back to what it was in F7.

### F10. A stop nobody would go to · 3 min · guest
**Steps:**
1. On Phone A, untick the cruise under Ama's **Choices** (Kwame skips it from F4).
2. Untick the cruise under Kofi's **Choices**.

**Expected:** after 1: the cruise says **1 of 3 going**. After 2: "Someone has to go to Island cruise on the Volta, or ask the group whether to skip it." and Kofi still joins it (ticked again when the sheet refreshes); the cruise still says **1 of 3 going**.

### F11. Who reads a note · 2 min · guest
**Steps:**
1. On Phone A, under Ama's **Choices**, type "Driving" in **A note for the organisers** and tap **Save**.
2. On Phone B open **Who's coming**.

**Expected:** Phone B shows Kwame's own note, "Vegetarian", but no note under Ama.

### F12. Taking off the last person on a stop · 3 min · guest
**Steps:**
1. Carry on from F10 (Ama and Kwame skip the cruise, Kofi joins it, 3 of 3). On Phone A tap **Choices** under Kofi, then **Take off the list** and **Take off**.

**Expected:** Kofi is gone; **Who's coming** says "2 of 3" with "1 place nobody has named yet"; the pass still says 3 people and the cruise still says **1 of 3 going**: his place stays so the cruise isn't left empty.

### F13. Leaving takes you off the list · 2 min · guest
**Steps:**
1. On Phone B tap **Who's in**, **Leave this plan**, then **Leave**.

**Expected:** on Phone A within 15 seconds: Kwame is no longer in **Who's coming**, which says "1 of 2" (Ama, and the place F12 kept), and the pass says 2 people; the cruise says **1 of 2 going**.

### F14. A stop the planner kept for part of the group · 4 min · guest
**Steps:**
1. On a new plan for 6 (A1, A2), tap **Change or book**, set the cruise for 2 of the group in the planner and **Save for the group**.
2. On the group page tap **I'm coming**, then add Kofi.

**Expected:** after 1: the cruise says **2 of 6 going**. After 2: it still says **2 of 6 going**: names fill the cruise's places first and never add to it by themselves. **Change or book** still shows the cruise for 2.

## G. Booking and paying together

Booking a shared plan and splitting the payment (#101, D177, D178, D179). Run on staging in Paystack test mode (test cards and mobile money numbers: `docs/paystack-test-guide.md`), with three phones: **Phone A** (Ama, organiser), **Phone B** (Kwame) and **Phone C** (Esi), all joined and on **Who's coming** (F1, F2). Use a plan for 3 whose stops are all priced and book at once (no "Prices to confirm", no stop asked of a partner), a week or more ahead. Until booking opens to guests, only a signed-in sys-admin can book (D69), so Phone A is Josh's browser signed in as a sys-admin; the paying tests are for anyone. Expected results were worked out by running the code (`scripts/split-check.mjs` and the production build, 16 Dec 2026).

### G1. Book the group's plan · 5 min · sysadmin
**Steps:**
1. On Phone A tap **Change or book**, then **Book** in the planner's dock. Fill in your name and number, tick the terms and tap **Book**.

**Expected:** you land back on the group page, not on Paystack. Under the pass, a card says "Booked · SNCH-…", **Waiting for payment**, "GH₵0 of GH₵… paid" (the plan's total) and "Choose by <15 minutes from now>", with **I'll pay it all** and **Split it**. Do G3 and G4 within those 15 minutes; if they run out, the card says "Nothing was paid or split in time, so the places were let go." and you book again. On Phone B, within 15 seconds, the same card with no buttons. In a private window that hasn't joined, no card.

### G2. A group books once · 2 min · sysadmin
**Steps:**
1. On Phone A tap **Change or book**, then **Book** again and send it.

**Expected:** "The group has booked this plan already (SNCH-…). Open the group's page to pay." and no second booking.

### G3. Seeing the shares · 3 min · sysadmin
**Steps:**
1. On Phone A tap **Split it**. Leave **Equal shares**, Kwame and Esi ticked, and tap **See the shares**.
2. Choose **Amounts I choose**, type amounts that don't add up to the total, and tap **See the shares**.

**Expected:** after 1: three shares (You, Kwame, Esi) that add up to the total, any odd pesewas on the first, and "Everyone pays by <tomorrow, this time>; the places are held until then." After 2: "The shares come to … cedis; they have to come to …" and no shares.

### G4. Splitting · 2 min · sysadmin
**Steps:**
1. Choose **Equal shares** again, **See the shares**, then **Split it like this**.

**Expected:** the card lists Ama (you), Kwame and Esi, each with their share and "GH₵… to pay", and "every share by <tomorrow, this time>". On Phone B within 15 seconds: the same list with "Kwame (you)" and **Pay my share · GH₵…**, and the line about the booking terms the organiser agreed to.

### G5. Paying a share · 4 min · guest
**Steps:**
1. On Phone B tap **Pay my share**. On Paystack pay with a test **card**.

**Expected:** Paystack shows Kwame's share. Back on the group page, within a minute Kwame's row says **Paid** and "GH₵… of GH₵… paid" goes up by his share. The card still says **Waiting for payment**: the booking waits for every share.

### G6. Leaving checkout and paying later · 4 min · guest
**Steps:**
1. On Phone C tap **Pay my share** and close Paystack's page without paying.
2. Tap **Pay my share** again straight away; then pay with a test **mobile money** number.

**Expected:** after 1: Esi's row still has "GH₵… to pay". After 2: the same Paystack page opens again (no new charge), and once paid her row says **Paid**. Nobody is charged twice.

### G7. Someone can't pay · 4 min · guest
**Steps:**
1. On a second plan split three ways (repeat G1, G3, G4 on a new plan), on Phone C tap **I can't pay**, then **Take me out**.

**Expected:** Esi's row says "dropped out"; Ama's and Kwame's shares go up by half of Esi's each (any odd pesewa to Ama) and still add up to the total; Phone B sees its new "GH₵… to pay" within 15 seconds. **Pay my share** is gone from Phone C. (Someone who has already paid their whole share never takes on part of it: only those still owing do.)

### G8. The organiser covers a share · 3 min · sysadmin
**Steps:**
1. Carry on with the second plan from G7 (Esi dropped out, Kwame hasn't paid). On Phone A tap **Cover Kwame's share**.

**Expected:** Kwame's row says "covered by the organiser", with no amount to pay; Ama's share is now the whole total. Phone B no longer has **Pay my share**.

### G9. The last share confirms the booking · 4 min · sysadmin
**Steps:**
1. Back on the first plan (G4 to G6: Kwame and Esi have paid), on Phone A tap **Pay my share** and pay Ama's share with a test **mobile money** number.

**Expected:** within a minute the card says **Paid in full** and every row **Paid**. In the back office the booking is paid, with one payment per payer (SNCH-…-1, SNCH-…-P2-1, SNCH-…-P3-1), and a receipt for each (on staging, sent only to allowlisted numbers and emails).

### G10. The deadline passes with a share unpaid · 10 min · sysadmin
**Steps:**
1. On a third plan, split three ways and let Kwame pay his share.
2. In Supabase, set the booking's `hold_expires_at` and its active holds' `expires_at` to a minute ago; wait two minutes.

**Expected:** the card says **The time to pay ran out** and "Not every share was in by the deadline, so the places were let go. Everyone who paid gets it back in full." System → Payments lists Kwame's payment as refunded automatically; Paystack shows a full refund on it.

### G11. Cancelling a split booking · 5 min · backoffice
**Steps:**
1. Open the booking from G9 in the back office and cancel it at the guest's request; look at the refund before confirming.

**Expected:** the refund follows the booking's terms for how far away the trip is, and goes back to each payer in proportion to what they paid: with equal shares, each payer gets the same back, give or take a pesewa.

### G12. Paying later, with a new checkout · 35 min · guest
**Steps:**
1. On a plan split three ways, on Phone C tap **Pay my share** and close Paystack's page without paying.
2. Wait 31 minutes, tap **Pay my share** again and pay with a test card.

**Expected:** after 2: a new Paystack page opens (its reference ends -P3-2 in the back office, not -P3-1); once paid Esi's row says **Paid**, and the first, unpaid attempt charges nothing.

### G13. The organiser's booking page asks for their own share · 3 min · sysadmin
**Steps:**
1. On a plan split three ways in equal shares (G4) where Kwame has paid (G5) and nobody else has a Paystack page open, on Phone A open the booking's own page (**Open the booking** on the group's card).
2. Tap **Pay** and look at the amount on Paystack's page, then close it without paying.

**Expected:** after 1: Next up says "Pay GH₵… to keep your places" with Ama's own share (a third of the total, any odd pesewas on hers), and the button says **Pay GH₵…**, the same amount; not GH₵0, not the deposit and not the total less what Kwame paid. After 2: Paystack asks for the same amount. With three shares of GH₵411 that is GH₵411 (worked out with `scripts/split-check.mjs` on the production build, 19 Dec 2026).

### G14. The organiser has paid their share, the others haven't · 3 min · sysadmin
**Steps:**
1. On a new plan split three ways in equal shares (G4), before Kwame or Esi pays, on Phone A open the booking's own page and pay Ama's share with a test card.
2. Back on the booking page, wait for the payment to show.

**Expected:** Next up says **You've paid your part** and "The others have … to pay theirs. If they don't, the places go and you get yours back.", with no Pay button and no "Pay GH₵0". The pass still says **Your places are held** and "Left to pay" the others' shares (worked out with `scripts/split-check.mjs`, 19 Dec 2026).

## H. A surprise: the organisers' side

A plan made a surprise for its guest of honour (#134, D180). Use the plan from A with Phone A as its organiser and Phone B as a member. **Phone C** is the guest of honour: a third phone or browser, with a number that is not in the plan.

### H1. Making it a surprise · 4 min · guest
**Steps:**
1. On Phone A, on the group page, tap **Make it a surprise**.
2. Type Kojo as the first name, "Keep Saturday free." as what their link says, "Something for the water" as what to wear. Leave the date and pick-up time ticked and **One stop at a time** chosen. Type Phone C's number.
3. Tap **Make it a surprise**.

**Expected:** the sheet's title becomes "A surprise for Kojo" and **Send Kojo their link** appears. Behind the sheet, the group page shows "A surprise for Kojo" with "Don't send this page to Kojo. Kojo gets a link of their own, and each stop opens 30 minutes before it starts."

### H2. What a member sees · 2 min · guest
**Steps:**
1. On Phone B open the group page.

**Expected:** "A surprise for Kojo" with the same line, but no settings button. The plan, votes and comments are as before.

### H3. The group's link without joining · 3 min · guest
**Steps:**
1. On Phone C open the group's own link (`/g/<code>`, as if someone forwarded it).

**Expected:** the pass says "A plan shared with you" with no date or group size; the box says **Join to see the plan** and "This plan is kept for the people planning it." No stops, prices, names, comments or total; no dock. A preview of the link in WhatsApp says "A plan shared with you. Join to see it."

### H4. The guest of honour can't join · 2 min · guest
**Steps:**
1. On Phone C tap **Join**, type Kojo and Phone C's number, and go on.

**Expected:** with a Ghana number, the sheet says a code was sent, but no text arrives; typing any code says "That code didn't work. Check the message, or ask for a new code." With a number outside Ghana, the same words at once. Nothing says the plan is a surprise.

### H5. A clue, and opening a stop early · 3 min · guest
**Steps:**
1. On Phone A tap a stop. Under **For Kojo**, type "Bring sunglasses" and tap **Save**.
2. Tap **Open it for Kojo now**.

**Expected:** after Save the clue stays in the box. After **Open it for Kojo now** the sheet says "Open for Kojo." (the guest of honour's page shows this stop on the day; see I3).

### H6. A number already in the plan · 2 min · guest
**Steps:**
1. On Phone A open the surprise settings, type Phone B's number as Kojo's number and tap **Save**.

**Expected:** "That number is already in this plan, so they can see it. Ask them to leave it first." Nothing else changes.

### H7. Booking a surprise · 6 min · guest
**Steps:**
1. On Phone A book the plan as in G1; back on the group page tap **I'll pay it all** and pay with a test card.
2. Back on the group page, tap **Open the booking** under the card.

**Expected:** under the pass: "A surprise: keep this page, its messages and its calendar entry to yourself. The partners know not to contact the person it's for, and it has no link to share with them." There is no **Plan it with your group**, and **Add to my calendar** gives a file with no link in it. On the back office's booking page a red "A surprise" box says the same to staff. In the back office, the partner's Home and Trips show the stop with "It's a SURPRISE: don't contact the person it's for. Reply only through us." (and the partner's text and email start with it). Kojo's name appears nowhere on the partner's side.

### H8. Turning it off · 2 min · guest
**Steps:**
1. On Phone A open the surprise settings and tap **Not a surprise any more**.
2. On Phone C reload the guest of honour's link and the group's link.

**Expected:** the guest of honour's link says the page isn't there any more. The group's link shows the plan to anyone again, and Phone C's number can now join. The booking from H7 no longer says it's a surprise, on its page or the partner's.

### H9. Made a surprise after booking · 4 min · guest
**Steps:**
1. Share a new plan, book and pay it from the group as in H7, before making it a surprise.
2. Then on Phone A tap **Make it a surprise** and save as in H1.

**Expected:** from then on the booking page and the partner's Home and Trips say it's a surprise, as in H7, and **Plan it with your group** is gone from the booking page.

## I. A surprise: the guest of honour's link

Phone C opens the link from **Send Kojo their link** (H1), `/s/<code>`.

### I1. Before the day · 3 min · guest
**Steps:**
1. On Phone C open the link a day or more before the trip.

**Expected:** a card: "Kojo, your friends have planned something", "Keep Saturday free.", "Wear: Something for the water", the date and pick-up time, and a countdown in days, hours and minutes. Under it: "That's all for now. Come back on the day: the plan opens one part at a time." No stops, prices or names, and nothing about how many stops there are.

### I2. Hiding the date and pick-up · 2 min · guest
**Steps:**
1. On Phone A untick **The date** and **The pick-up time** in the surprise settings and **Save**.
2. Reload Phone C.

**Expected:** the teaser and what to wear only: no date, pick-up time or countdown.

### I3. On the day, one stop at a time · 5 min · guest
**Steps:**
1. Use a plan whose date is today (share a new one from the planner with today's date, make it a surprise as in H1).
2. Open the guest of honour's link at different times of the day.

**Expected:** "Your day · N of M open". A stop shows its time, name and place from 30 minutes before it starts; before that it says "Sealed until HH:MM" (30 minutes before its time) with its clue. A stop opened early (H5) shows at once. The page updates by itself within a minute while it's open.

### I4. All at once · 3 min · guest
**Steps:**
1. On Phone A choose **All at once** in the surprise settings with a time a few minutes from now, and **Save**.
2. Watch Phone C.

**Expected:** every stop says "Sealed until" that time; at the time (within a minute) all of them open. With no time set they say "Sealed for now" until an organiser taps **Open it all now**.

## J. Split settings and paying by deposit

System → Groups and split payment (#548, D191, D193) and an occasion that pays a split by deposit (D192). The settings tests need Josh's sys-admin account with two-step sign-in on; the paying tests use three phones as in section G, on staging in Paystack test mode. Put the settings back to the defaults after J4 (J5 does it). Expected results were worked out by running the code (`scripts/split-check.mjs` and the production build, 17 Dec 2026).

### J1. Reading the settings · 2 min · sysadmin
**Steps:**
1. Open System → **Groups and split payment**.

**Expected:** five settings with the defaults: 24 hours to pay, 12 hours before the trip, 60 minutes, 15 minutes for a group booking, smallest share 1 cedi; "Using the defaults: nothing saved yet." (or when last saved). On the right, **Fixed rules**, seven of them.

### J2. Saving needs two-step sign-in · 2 min · sysadmin
**Steps:**
1. With two-step sign-in off for your account, change 24 to 48 and tap **Save**.

**Expected:** "Two-step sign-in required", with how to turn it on in Settings → Security; nothing saved.

### J3. A number outside its range · 2 min · sysadmin
**Steps:**
1. With two-step sign-in on, set the hours to pay to 1 and the minutes to offer a split to 90, and tap **Save**.

**Expected:** "The least time to offer a split can't be longer than the time the group has to pay." and nothing saved.

### J4. Saving · 3 min · sysadmin
**Steps:**
1. Tap **Undo changes** (J3's numbers weren't saved), then set the hours to pay to 48 and the group booking hold to 30, and tap **Save**.
2. Open System → Activity.

**Expected:** after 1: "Saved" with "payHours: 24 → 48, chooseMinutes: 15 → 30" and "Last saved …". After 2: an entry `split.settings.update` with the same changes.

### J5. The settings at work · 10 min · sysadmin
**Steps:**
1. With J4's settings, book a shared plan (G1).
2. Split it (G3, G4).
3. Book any other day from the planner, not from a group.
4. Back in System → Groups and split payment, tap **Back to the defaults**, then **Save**.

**Expected:** after 1: the card says "Choose by <30 minutes from now>". After 2: "every share by <48 hours from now>". After 3: the booking page holds the places for 15 minutes, as before. After 4: the defaults are saved, and a split set in 2 keeps its 48-hour deadline.

### J6. An occasion that pays by deposit · 4 min · sysadmin
**Steps:**
1. System → Themes → **Anniversary or birthday** → **Status**: set **When a group splits the bill** to *Deposit first*; publish. (Not Lake day-out: its day-trip policy takes everything up front, so there's no deposit to split.)

**Expected:** the review lists "How a split is paid" as a change; after publishing, History has the new version.

### J7. Paying the deposit parts · 6 min · guest
**Steps:**
1. On a new plan for 3 for an anniversary or birthday, at least a fortnight ahead (so the balance date comes after the split's deadline), book it (G1) and split it equally (G3, G4).
2. On Phone B tap **Pay my deposit** and pay with a test card; then on Phone C with a test mobile money number.

**Expected:** after 1: the card says "Deposit now (GH₵… in all), the rest of each share by <the balance date>", each row "GH₵… deposit to pay" (each share's deposit part: the policy's deposit percent of the share, the parts adding up to the deposit), and **Pay my deposit · GH₵…**. After 2: those two rows say "Deposit paid"; the card still says **Waiting for payment**.

### J8. The last deposit part confirms it · 4 min · sysadmin
**Steps:**
1. On Phone A tap **Pay my deposit** and pay.

**Expected:** within a minute the card says **Confirmed** and "Confirmed. The rest of each share by <the balance date>."; each row "GH₵… to pay" (the rest of the share), and each payer's button reads **Pay my share · GH₵…** for the rest.

### J9. Paying the rest · 6 min · guest
**Steps:**
1. On each phone tap **Pay my share** and pay the rest.

**Expected:** after the last: **Paid in full**, every row **Paid**.

### J10. Back to all at once · 2 min · sysadmin
**Steps:**
1. Set the occasion back to *All at once* and publish. Book and split a new plan on it.

**Expected:** the new booking asks for each whole share by the deadline (section G), with no deposit.

## K. Who has paid and reminders

The payment tracker and reminders on a split bill (#102, D217, D218). Three phones as in section G: **Phone A** (Ama, organiser, Josh's sys-admin browser), **Phone B** (Kwame) and **Phone C** (Esi), all joined and on **Who's coming**, on staging in Paystack test mode. Here Phone B and Phone C join with Ghana mobile numbers (texts go only to Ghana numbers until WhatsApp is set up; K11 tries one from abroad). On staging texts reach only numbers on `NUXT_MESSAGES_ALLOWLIST`: put Phone B's and Phone C's numbers on it (in +233… form) to see the texts arrive; a number not on it is held, and the organiser still sees "Reminded …". Texts start with the site's short name (`NUXT_PUBLIC_BRAND_SHORT`, or the name when it isn't set); below it is written <site>. Expected results were worked out by running the code (`scripts/split-check.mjs`, `tests/unit/booking/split-reminders.test.ts` and the production build, 19 Dec 2026).

### K1. What a member sees · 3 min · guest
**Steps:**
1. On Phone A book a plan for 3 and split it equally between Ama, Kwame and Esi (G1, G3, G4).
2. On Phone B look at the booking card.

**Expected:** "0 of 3 have paid · every share by <the deadline>". Three rows: **Ama** "Not paid yet", **Kwame (you)** with his share and "GH₵… to pay", **Esi** "Not paid yet". No amount for Ama or Esi, no total paid in cedis, no **Remind** buttons and no **Show everyone's amounts** box.

### K2. What an organiser sees · 2 min · sysadmin
**Steps:**
1. On Phone A look at the same card.

**Expected:** "GH₵0 of GH₵… paid · every share by <the deadline>"; each row with its share and "GH₵… to pay". Under Kwame and Esi: **Remind Kwame**, **Remind Esi**, **Cover … share** and **Take out of the split**; none under Ama (you). Below the list: **Remind everyone who hasn't paid**, the box **Show everyone's amounts to the group** (not ticked), and "Each person paying gets a message (and an email where there is one) when the bill is split, and anyone still owing 3 hours before the deadline. If there's no way to reach someone's number, I say so beside their name. You can remind someone yourself every 6 hours."

### K3. Showing the amounts · 3 min · sysadmin
**Steps:**
1. On Phone A tick **Show everyone's amounts to the group**.
2. Wait 15 seconds and look at Phone B.
3. On Phone A untick it, and look at Phone B again after 15 seconds.

**Expected:** after 2: Phone B shows every share and "GH₵0 of GH₵… paid". After 3: back to K1 (only Kwame's own amount).

### K4. The first text · 6 min · guest
**Steps:**
1. Wait up to 5 minutes after the split in K1.
2. Look at the texts on Phone B, Phone C and Phone A.
3. On Phone A look at the card.

**Expected:** after 2: Phone B: "<site>: Kwame, the bill for the trip on <trip day> (SNCH-…) is split. Your share is GHS …, to pay by <time day date>. If a share is missing then, the places go and everyone who paid is refunded. Pay: <the group page's link>". Phone C the same with Esi's name and share. Phone A gets none (Ama split it). Tapping the link opens the group page. After 3: "Reminded <time>" under Kwame and Esi. No second text comes in the next 10 minutes.

### K5. Remind everyone who hasn't paid · 3 min · sysadmin
**Steps:**
1. On Phone A tap **Remind everyone who hasn't paid**.

**Expected:** "Reminder sent to 2 people." Within a minute Phone B gets "<site>: Kwame, Ama asks you to pay your share, GHS …, for the trip on <trip day> (SNCH-…) by <time day date>. Pay: <link>", and Phone C the same for Esi. "Reminded <time>" moves to now.

### K6. Not again within 6 hours · 2 min · sysadmin
**Steps:**
1. On Phone A tap **Remind Esi**.
2. Tap **Remind everyone who hasn't paid**.

**Expected:** after 1: "Esi had a reminder from the organisers in the last 6 hours. You can remind them again after <time>." (6 hours after K5) and no text. After 2: "Nobody was reminded. 2 had one in the last 6 hours."

### K7. Paying shows on everyone's card · 4 min · guest
**Steps:**
1. On Phone B tap **Pay my share** and pay with a test card.
2. Back on the group page, wait 15 seconds and look at Phone C.
3. Look at Phone A.

**Expected:** after 2: Kwame "Paid", Ama and Esi "Not paid yet", "1 of 3 have paid". After 3: Kwame's row "Paid" with no **Remind** button; **Remind everyone who hasn't paid** is gone (only Esi still owes); **Remind Esi** stays.

### K8. The last call · 85 min · sysadmin
**Steps:**
1. In System → Groups and split payment set the hours to pay to 4 and save (J4).
2. Book and split a new plan equally between Ama, Kwame and Esi; pay nobody's share.
3. Wait 1 hour and 15 minutes.
4. Put the hours to pay back to 24 and save.

**Expected:** after 2: the start texts as in K4, "every share by <4 hours from now>". After 3: Phone B: "<site>: Kwame, 3 hours left: your share, GHS …, for the trip on <trip day> (SNCH-…) is due by <time day date>. If a share is missing then, the places go and everyone who paid is refunded. Pay: <link>"; Phone C the same for Esi; Ama the same by text and email at the booking's contact, with her own name. Nothing more until the deadline.

### K9. The rest of a deposit split · 10 min · sysadmin
**Steps:**
1. With an occasion set to pay a split by deposit (J6), book a plan for 3 whose balance date (on the card after splitting) is 7 days away or less but after the split's deadline, split it equally and have all three pay their deposit (J7, J8).
2. Wait up to 5 minutes.

**Expected:** each payer gets "<site>: <name>, the rest of your share for the trip on <trip day> (SNCH-…), GHS …, is due by <balance date>. Pay: <link>", once; Ama's goes to the booking's contact. If the balance date is tomorrow or today, that one text is the only balance text.

### K10. Who has paid, all paid · 2 min · guest
**Steps:**
1. Pay Esi's and Ama's shares in K1's booking.
2. Look at Phone C.

**Expected:** **Paid in full**, every row "Paid", "3 of 3 have paid". No more reminders come.

### K11. A number from abroad · 5 min · sysadmin
**Steps:** With WhatsApp off.
1. Book and split a new plan between Ama, Kwame and a third friend who joined with a number outside Ghana (for example +44 7700 900123, as in section 0).
2. After 5 minutes, on Phone A look at the friend's row, then tap **Remind <friend>**.

**Expected:** after 2: under the friend "I can't reach them: tell them yourself" instead of "Reminded …" (Kwame has one); tapping Remind says "<friend> couldn't be reached by message or email. Tell them yourself." With **Remind everyone who hasn't paid**, the line ends "I can't reach <friend>: tell them yourself."

### K12. With WhatsApp on · 20 min · sysadmin
**Steps:** WhatsApp has to be on for staging (the WhatsApp plan, 01), and Phone B on the allowlist with WhatsApp.
1. Book and split a new plan between Ama and Kwame. Wait 11 minutes and look at Phone B.
2. On Phone A tap **Remind Kwame**, then tap it again.
3. Look at Phone B 3 hours before the deadline (by default; System → Reminders).

**Expected:** after 1: one WhatsApp message, "Your share for the group's Show Up And Go trip on …", with **Open the group's page**, no second one, and no text. Phone A says "Reminded <time>" under Kwame, and below the list the words are as in K2. After 2: a second message, "Ama asks you to pay it."; the second tap says he had a reminder from the organisers in the last 6 hours (by default), and nothing comes. After 3: another message, "3 hours left."


## L. A team budget

A company paying for a team trip (#103, D219, D220). Three phones as in section K: **Phone A** (Ama, organiser, Josh's sys-admin browser), **Phone B** (Kwame), **Phone C** (Esi), on a plan for 3 whose stops are all priced, each person's part about GH₵411 (one stop at GH₵411 a person, or any plan: below, "the part" is what **Who's coming** shows for that person). The company is "Test Company Ltd" and the allowance GH₵300. Expected results were worked out by running the code (`scripts/split-check.mjs`, `tests/unit/booking/team-budget.test.ts` and the production build, 19 Dec 2026).

### L1. Setting a team budget · 3 min · guest
**Steps:**
1. On Phone A open **Who's coming** and tap **A company is paying? Set a team budget**.
2. Type "Test Company Ltd", keep **An allowance for each person**, type 300 and tap **Save the budget**.
3. On Phone B open **Who's coming**.

**Expected:** after 2: "Team budget: Test Company Ltd pays up to GH₵300 a person. Choose within it, or pay anything over it yourself." and **Change the team budget**. After 3: the same line, no link to change it, and no **A company is paying?** link.

### L2. What a budget can't be · 2 min · guest
**Steps:**
1. On Phone A tap **Change the team budget**, type "www.testcompany.com" as the company and tap **Save the budget**.
2. Put back "Test Company Ltd", type 0.50 as the amount and save.

**Expected:** after 1: "Just the company's name, please: no links or numbers." After 2: "The amount has to be from 1 cedi to 1,000,000 cedis." The budget stays GH₵300.

### L3. Who is over the allowance · 2 min · guest
**Steps:**
1. On Phone B look at **Who's coming**.

**Expected:** under each person's "about GH₵…", "GH₵… over the allowance": the part less GH₵300 (GH₵111 for a part of GH₵411). Someone whose part is GH₵300 or less shows no such line.

### L4. A budget for the whole team · 2 min · guest
**Steps:**
1. On Phone A change the budget to **A budget for the whole team**, 900, and save.

**Expected:** "Team budget: Test Company Ltd pays up to GH₵300 a person (GH₵900 for the team of 3)." The lines over the allowance are as in L3.

### L5. Splitting by the budget · 5 min · sysadmin
**Steps:**
1. On Phone A book the plan (G1) and tap **Split it**.
2. Leave the first choice, "Test Company Ltd pays up to GH₵300 each; anyone over pays the rest", and tap **See the shares**.
3. Tap **Split it like this**.

**Expected:** after 1: that choice is first and picked; on Phone B there is no **I can't pay** under Kwame's share after the split; there is no **Who pays a share** list; "You pay for Test Company Ltd in one payment, with one receipt for the company. Each person over the allowance pays the rest with their own receipt." After 2: "Test Company Ltd (you pay)" with the total less the others' shares, Kwame and Esi each with their part less GH₵300; the three add up to the total. After 3: the card says "Test Company Ltd pays up to GH₵300 a person; anyone over it pays the rest.", Ama's row "Ama (you) for Test Company Ltd", and Phone B's **Pay my share · GH₵…** is Kwame's part less GH₵300. No "Deposit" anywhere, even on an occasion set to *Deposit first* (J6).

### L6. Paying, and the company's receipt · 8 min · sysadmin
**Steps:**
1. On Phone B and Phone C pay each share with a test card or test mobile money.
2. On Phone A tap **Pay my share** and pay.
3. Open the booking contact's email (Phone A's), and Phone B's texts.

**Expected:** after 2: **Paid in full**. After 3: the company's receipt, subject "Receipt: GH₵… paid for SNCH-… by Test Company Ltd", with "Paid by: Test Company Ltd, for the team.", "Allowances, up to GH₵300.00 a person for 3 people: GH₵900.00" and "Beyond the allowances (the organiser's own choices, …): GH₵…" (Ama's own part over GH₵300: the company's payment less GH₵900). One receipt for the company. Phone B (a Ghana number on the allowlist): "<site>: GHS … paid for SNCH-…, your part beyond Test Company Ltd's allowance, ref SNCH-…-P2-1. …".

### L7. Choosing within it · 6 min · sysadmin
**Steps:**
1. On a new plan for 3 with the GH₵300 allowance, have Esi open **Choices** and skip stops until her part is GH₵300 or less (her line over the allowance goes).
2. Book it and split it by the budget; look at the shares.

**Expected:** two shares only: Test Company Ltd and Kwame. Esi has no share and no **Pay my share**; her row isn't in the list of payers.

### L8. Nobody over the allowance · 3 min · sysadmin
**Steps:**
1. On a new plan, set the allowance to 1000, book it and choose the budget in **Split it**, then **See the shares**.

**Expected:** "Everyone is within Test Company Ltd's allowance, so the company pays it all: tap I'll pay it all." and no shares.

### L9. Taking the budget off · 2 min · guest
**Steps:**
1. On Phone A tap **Change the team budget**, then **No budget**.
2. Look at **Who's coming** on Phone B.

**Expected:** after 1: only **A company is paying? Set a team budget** for Phone A. After 2: no team budget line and no "over the allowance" lines. A booking already split by the budget keeps it.

### L10. A trip the host linked to a company · 3 min · guest
**Steps:**
1. Ask the host to link the team's booking to Test Company Ltd's record (companies and invoices plan, E1), then open **Who's coming** on Phone A and tap **Change the team budget**.

**Expected:** "The host linked this trip to Test Company Ltd's account, so its name is on the receipt and the invoice." The form asks only for the budget and its amount, with no box for the company's name. The rest is tested in the companies and invoices plan, section E.

## M. Splitting a day the host prices

A group's booking that waits for the host's price, split once it's quoted (#534, D221, D222). Three phones as in section K; Phone A is Josh's sys-admin browser, which also sends the quote from the back office (Bookings). The plan is a **team day-out** for 3 (team day-outs always book by quote), at least a week ahead. Expected results were worked out by running the code (`scripts/split-check.mjs` and the production build, 19 Dec 2026).

### M1. Waiting for the price · 4 min · sysadmin
**Steps:**
1. On Phone A make a team day-out plan for 3, share it, have Kwame and Esi join and tap **I'm coming**, then book it (G1).
2. Look at the card on Phone A and on Phone B.

**Expected:** **Asked for a price**. Phone A: "The host is pricing the day. Once the quote comes, you can pay it all or split it here." Phone B: "… the organisers can split it here." No **Split it** yet.

### M2. The quote comes in · 4 min · sysadmin
**Steps:**
1. In the back office open the booking and send a quote: a price for each stop and a last day 5 days from today.
2. Back on the group page on Phone A, wait 15 seconds.

**Expected:** **Priced · waiting for payment**, "The host's price is in. Pay it all, or split it so each person pays their own share. The quote is open until the end of <the last day>; a split gives everyone until its own deadline, never after that.", with **I'll pay it all** and **Split it**.

### M3. Splitting the quote · 4 min · sysadmin
**Steps:**
1. Tap **Split it**, keep **Equal shares** with Kwame and Esi ticked, tap **See the shares**, then **Split it like this**.

**Expected:** three equal shares of the quote's total (odd pesewas to the first); "Everyone pays by <24 hours from now>." with no line about places held. After splitting: "every share by <24 hours from now>" and "The booking is confirmed when the last share is in; if one is missing at the deadline, the quote ends and everyone who paid is refunded." The texts of section K4 go out (if the numbers are on the allowlist), saying "the quote ends" instead of "the places go".

### M4. The host can't change a split quote · 3 min · sysadmin
**Steps:**
1. In the back office, on the booking, change a stop's price and send the quote again.
2. Tap **Change the date** and pick another day.

**Expected:** after 1: "The group has split this quote between them, so its price is set. Cancel it to price it again." and nothing changes. After 2: "The group is paying this quote in shares, so its day can't change until it's paid. Cancel it to start again."

### M5. Paying the shares · 8 min · guest
**Steps:**
1. On Phone B and Phone C pay each share (test card, test mobile money).
2. On Phone A pay the last share.

**Expected:** after 1: on Phone B the card still says **Priced · waiting for payment**, "2 of 3 have paid" (on Phone A, "GH₵… of GH₵… paid"). After 2: within a minute **Paid in full**; the back office shows the booking paid.

### M6. A quote whose last day is today · 4 min · sysadmin
**Steps:**
1. Before 22:00, book another team day-out plan for 3 (M1) and send a quote whose last day is today.
2. Tap **Split it**, choose equal shares and **See the shares**.

**Expected:** "Everyone pays by <tomorrow's day and date>, 00:00": midnight tonight, when the quote ends, not 24 hours from now. (After 23:00 it says "Too little time is left on the quote or before the trip to split it: pay it in one go.")

### M7. The deadline passes on a split quote · 6 min · sysadmin
**Steps:**
1. Split M6's quote, and pay only Kwame's share.
2. Wait until after midnight (or run it in the evening and look the next morning).

**Expected:** the card says **The time to pay ran out**, "Not every share was in by the deadline, so the quote ended. Everyone who paid gets it back in full."; Kwame gets a refund receipt; System → Payments lists the refund ("… so the booking ended and this share was refunded in full."). **Pay my share** is gone, and the booking page's Pay says the quote has ended.

### M8. The booking page of a split quote · 2 min · sysadmin
**Steps:**
1. On a quote split as in M3, open the booking page from **Open the booking** (Phone A).

**Expected:** "Pay … by <the split's deadline day>", not the quote's last day. Paystack asks Ama for her own share.

## N. Shared plans' limits as settings (#662, D276)

Saving needs two-step sign-in. Put the settings back at the end (N4).

### N1. The settings and their defaults · 2 min · sysadmin
**Steps:** Open **System → Groups and split payment** and scroll below the split payment's settings.

**Expected:** a **Shared plans** card: **People who may join one plan** 200 (10 to 200, "Members with their own link, not names on the list. At most 200: a day is priced for up to 200 guests."), **People a plan's list can name** 200 (10 to 200, "At most 200: a day is priced for up to 200 guests.") and **A surprise's stop opens before it starts** 30 minutes (0 minutes to 240 minutes, in steps of 5: 32 is refused). Under them (#1130): **Who can join a new plan, to begin with** Anyone with the link, **People who may wait to be let in to one plan** 30 (5 to 200), **Plans one phone number may be waiting on at once** 5 (1 to 20), **Requests this close together go as one message** 5 minutes (1 to 120) and **A no keeps the person's first name for** 14 days (1 to 60).

### N2. The list stops at the set number · 6 min · guest
**Steps:**
1. Set **People a plan's list can name** to 10 (reason "N2").
2. On a shared plan, **Who's coming** with 10 names (section F), tap **Add someone** for an eleventh.

**Expected:** "The list is full: a plan can name 10 people." The ten stay.

3. On a plan priced for 30 guests with 15 names, set the limit to 10, then change one person's note and their stops.

**Expected:** both save; nobody is taken off and the plan stays for 30 guests. Only adding a name is refused.

### N3. A surprise's stops open at the set time · 5 min · guest
**Steps:**
1. Set **A surprise's stop opens before it starts** to 60 minutes (reason "N3").
2. As an organiser open **Make it a surprise** (section H) on a plan that isn't one yet, make it, and on the trip day open the guest of honour's link (section I).
3. Set the minutes back to 30, and reload both.

**Expected:** 2: the sheet says "One stop at a time, 60 minutes before each", the group page "each stop opens 60 minutes before it starts"; each sealed stop says "Sealed until" an hour before it starts. 3: still an hour: the surprise kept the minutes it was made with. A surprise made before this keeps 30.

### N4. Put them back · 1 min · sysadmin
**Steps:** Set both back to their defaults, with the reason "Back to defaults".

**Expected:** "Nothing changed" at the defaults; History lists both changes.

### N5. A full plan takes no one new · 8 min · sysadmin
**Steps:**
1. Set **People who may join one plan** to 10 (reason "N5").
2. Share a new plan as "Ama". In a private window, open its link and join ten times over, closing the window after each: names "T1" to "T10", numbers +44 7700 900301 to +44 7700 900310 (numbers outside Ghana need no code).
3. Set the setting back to 200, wait 15 seconds, and join once more as "T10" with +44 7700 900310.

**Expected:** T1 to T9 join. T10 is refused: "This plan is full: it takes 10 people." After 3, T10 is in, and the plan shows 11 people.


## O. Flights on the plan (#644, D298)

Use a plan for 4 with a stay and one night, as in A1 but from **A stay at Senchi**. Phone A organises, Phone B has joined. A third phone or window (Phone C) has joined too.

### O1. Add my flight · 4 min · guest
**Steps:**
1. On Phone B tap **Flights**, then **Add my flight in**.
2. Type `kl589`, set **Lands** to 08:10, keep the first day, 1 person, 1 big bag. Tap **Save my flight**.

**Expected:** "Saved. The organisers can see it." and the flight reads "Flight KL 589, lands 08:10 · 1 person, 1 big bag" with its date.

### O2. Who sees it · 3 min · guest
**Steps:** Look at **Flights** on Phone A and on Phone C, then open the plan's link in a private window without joining.

**Expected:** Phone A lists Phone B's name and flight under **Everyone's, for the organisers**. Phone C's button says "Flights · 1 added", and its sheet shows no name or flight but its own. The private window has no Flights button.

### O3. The same flight shares a car · 5 min · guest
**Steps:**
1. On Phone C add KL 589 at 08:10 on the same day, for 2 people.
2. On Phone A tap **Change or book**, then **Add the pick-up**.

**Expected:** one arrival, KL 589 at 08:10, with 3 people. "It has the flights your group gave."

### O4. The dates move · 4 min · guest
**Steps:** On Phone A move the plan two weeks on and tap **Save for the group**. Look at Phone B.

**Expected:** the button says **Check your flight**. The sheet says "The trip's dates have moved. Change this flight, or take it off." On Phone A the flight is marked "not on the trip's dates".

### O5. A flight that can't be saved · 2 min · guest
**Steps:** On Phone B tap **Change it**, type `soon` as the flight number and tap away.

**Expected:** "That doesn't look like a flight number. Try it like KL 589."

### O6. Leaving takes it with you · 2 min · guest
**Steps:** On Phone C tap **Who's in**, then **Leave this plan**. Look at **Flights** on Phone A.

**Expected:** Phone C's flight is gone.

### O7. After booking · 5 min · sysadmin
**Steps:** On Phone A book the plan, with the pick-up in it. Look at Phone B.

**Expected:** Phone B has no **Flights** button any more, and the booking has the flights as booked.

## P. The plan once it's booked (#753, D340)

Set up the outdoor cruise, the indoor class and the forecast as in the Weather plan's section 0 (0 and 01). Use two paid bookings, X and Y, each made by a group of 3 from its plan with the cruise on it, four or more days away, and System → Weather offering changes to groups (`The organiser pays what is more`). Phone B has joined both. P2 uses X and P3 uses Y: a moved stop is not offered a swap until its forecast is looked at again.

### P1. The booked times · 3 min · sysadmin
**Steps:** On Phone B open the group's plan and compare its stops with the trip card's.

**Expected:** the same stops at the same times on both. An organiser has no **Change or book**, and nobody has **Suggest something**.

### P2. A stop moved the same day · 6 min · sysadmin
**Steps:**
1. Keep X's plan open on Phone B.
2. On the booking's page ask to move the cruise to another departure, as in the Weather plan.
3. In the back office record the partner's yes. Wait 20 seconds and look at Phone B.

**Expected:** without a reload, the plan lists the cruise at its new time only.

### P3. A stop swapped · 8 min · sysadmin
**Steps:**
1. On Phone B comment "Can't wait" on the cruise in Y's plan.
2. Swap the cruise for an indoor stop from the booking's page, record the yes and pay what is more. Look at Phone B.

**Expected:** the indoor stop is listed at its time and price, with "Can't wait" under it. The cruise is not on the list. The bar at the bottom says **Booked**, not a price; the group's booking shows what was paid.

### P4. Still collecting · 3 min · sysadmin
**Steps:** Open a group's plan whose shares are not all paid yet.

**Expected:** the plan is listed as the group made it.

### P5. Staff change the date · 4 min · sysadmin
**Steps:** Keep X's plan open on Phone B. In the back office move X's booking to the next day. Wait 20 seconds.

**Expected:** without a reload, **When** and every stop say the new day.

## Q. Wishes for the host (#868, D377)

Phone A is the organiser and Phone B a friend, as in section 0.

### Q1. A cot goes with the plan · 4 min · guest
**Steps:**
1. On Phone A open Stays, tap **Change**, tap **Children, or a cot?**, choose two adults, one child and **A cot**, then **Show stays**, a stay that takes children and **Book this stay**.
2. In the planner tap **Plan it together** and share the plan. Open the group's page.

**Expected:** under the day, **Your wishes for your host** lists "Travelling with 1 child" and "A cot, please", and says they will be passed on when the trip is booked.

### Q2. Who reads them · 3 min · guest
**Steps:** Open the group's link on Phone B without joining, then join.

**Expected:** before joining there are no wishes on the page. After joining, Phone B reads the same two, with "The organisers can change them."

### Q3. An organiser changes them · 4 min · guest
**Steps:**
1. On Phone A tap **Change or book**. Take off "A cot, please".
2. On a day with free time, tap the free time, write "Somewhere to nap" and add it. Tap **Save for the group**.
3. Wait 20 seconds and look at Phone B.

**Expected:** Phone B lists "Travelling with 1 child" and the nap with its time, and no cot, without a reload.

### Q4. The host gets them · 5 min · backoffice
**Steps:** On Phone A tap **Change or book**, write another wish, don't save, and book. In the back office open the booking.

**Expected:** the booking's notes have one from the guest, "From the guest's plan: …", with every wish on the plan and the one just written. The group's page now says **What you asked your host for**.

### Q5. A card number is not kept · 2 min · guest
**Steps:** On a new plan write a wish holding a made-up card number, 4111 1111 1111 1111, and share the plan.

**Expected:** the group's page doesn't show that wish.

### Q6. Leaving · 3 min · guest
**Steps:** Make Phone B an organiser. On Phone B add a wish and save it, then leave the plan. Look at Phone A.

**Expected:** Phone B's wish is gone; Phone A's stay.

## R. Who can join (#1130, #1065, D428)

Use three browsers, each with its own number: **Kojo**, who shares the plan (+44 7700 900601), **Efua** (+44 7700 900602) and **Yaw** (+44 7700 900603). Numbers outside Ghana need no code. For the messages in R8, share the plan with Phone A's number from section 0 instead.

### R1. Both ways explained before the link exists · 3 min · guest
**Steps:** As Kojo, in the planner, tap **Plan it together**.

**Expected:** **Who can join?** shows two choices, both with their words: **Anyone with the link** ("For a group chat…"), chosen, and **Ask to join** ("For a post, or a link that may travel…"). First name and phone number are under them.

### R2. Share it as Ask to join · 2 min · guest
**Steps:** Pick **Ask to join**, type Kojo and his number, tap **Next**.

**Expected:** the plan opens. Under the ticket: "Ask to join is on. People with the link see the day, never who's in." and **Change**.

### R3. What someone outside sees · 3 min · guest
**Steps:** Tap **Invite**, copy the link, and open it as Efua.

**Expected:** "Kojo is planning this", the occasion, the day and about what it costs a person, the day's stops at their times, and **Ask to join**. No names but Kojo's, no comments, no votes, no meeting place. The shared words say "See the day and ask to join."

### R4. Ask · 3 min · guest
**Steps:**
1. As Efua tap **Ask to join**. Type Efua, her number, and "ring me on 024 455 5019" as the line. Tap **Next**.
2. Change the line to "Ama's cousin, from the choir" and tap **Next**.

**Expected:** 1: "Keep your line to 200 characters, with no links or phone numbers." 2: "You've asked, Efua", and, as her number is abroad, that I can't message it, so she should come back to this page.

### R5. Let her in · 3 min · guest
**Steps:** Leave both pages open. On Kojo's page wait up to 15 seconds, then tap **Let in**.

**Expected:** "1 person wants to join", with Efua and her line, and no number. After **Let in**, Efua's page turns into the plan within 15 seconds: "You're in, Efua", who's in, comments and where to meet.

### R6. Not this time · 4 min · guest
**Steps:**
1. As Yaw ask to join, with no line. As Kojo tap **Not this time**.
2. Clear Yaw's browser data for the site (or use a new private window), open the link and ask again with the same number.

**Expected:** 1: Kojo saw "Didn't say more" under Yaw. Yaw's page says "Not this time" and offers **Plan a day**. 2: "I can't check that number from here. If you've opened or asked to join this plan before, use that phone, or ask an organiser to help." (With a Ghana number and its code: "The organisers have closed this plan to you. If that looks wrong, ask them.")

### R7. Change your mind · 2 min · guest
**Steps:** As Kojo open **Who's in**, find Yaw under **Not in this plan** and tap **Allow again**. As Yaw ask once more, then tap **Take it back**.

**Expected:** Yaw can ask again, and nobody was added by Allow again. After **Take it back** his page offers **Ask to join** as at first, and Kojo's list of who asks is empty.

### R8. The messages · 10 min · sysadmin
**Steps:** With a plan shared by Phone A on **Ask to join**, have two people ask within a minute. Wait 6 minutes. Then let one of them in, using an allowlisted Ghana number for that person if you have a second.

**Expected:** Phone A gets one text: "… 2 people ask to join your trip on …. Let them in, or say not this time." with the plan's link and no names. The one let in gets "… you're in, for the trip on …".

### R9. Take someone out · 4 min · guest
**Steps:** As Efua write a comment. As Kojo open **Who's in**, tap **Take out** by Efua, read the box, then **Take Efua out**.

**Expected:** the box says her comments, votes and place go, that her number can't join again unless allowed, that she stops seeing the plan now, and that I won't message her. After it, her comment is gone, **Not in this plan** lists her as taken out, and her page is back to what R3 shows. Asking again is refused as in R6.

### R10. Open it to anyone with the link · 3 min · guest
**Steps:** As Kojo tap **Change**, pick **Anyone with the link**, read, tap **Yes, let anyone with the link join**. Open the link in a new private window.

**Expected:** before the yes: "This opens the plan up. Everyone with the link will read first names and comments again, wherever you've posted it." After it the page says "Anyone with the link can join.", and the new window reads the plan and who's in, with **Join**. Efua, taken out in R9, is still refused if she joins with her number.

### R11. A plan left alone · 2 min · guest
**Steps:** Share another plan without touching **Who can join?**. Open its link in a private window.

**Expected:** as before this change: the plan, who's in, and **Join**.

### R12. A surprise people ask to join · 4 min · guest
**Steps:** On a plan set to **Ask to join**, tap **Make it a surprise** for Kofi with his number (+44 7700 900604). Open the link in a private window, and ask to join with Kofi's number.

**Expected:** the page shows no name, day or stops, only a way to ask. Kofi is told "That code didn't work. Check the message, or ask for a new code."

### R13. The guest of honour asked first · 4 min · guest
**Steps:** On a plan set to **Ask to join** that isn't a surprise, ask to join as Kofi (+44 7700 900605) in a private window. As the organiser, see Kofi under "1 person wants to join". Then tap **Make it a surprise** for Kofi with that number.

**Expected:** Kofi's request is gone from the organiser's page, and nobody can let him in. His page shows no name, day or stops, and asking again says "That code didn't work. Check the message, or ask for a new code."

## S. Going with friends? on the home page (#1131)

### S1. From the home page to a shared plan · 5 min · guest
**Steps:**
1. On a phone, in a private window, open the home page and scroll to the dark **Going with friends?** box near the end. Tap anywhere on it.
2. Tap an occasion that isn't marked "Coming soon", then **Plan your day** (or trip) near the top.
3. Answer the questions, or tap **Show me my day**.

**Expected:** the box reads "Plan it together, vote on the stops, and each pay your own share." with nothing about "soon". 1: the page goes up to **Pick an occasion**, with "Pick one that's open and I'll lay out a day. Then you send it to your friends, and they vote." 3: as the day appears, **Plan it together** opens by itself.

### S2. It opens once · 2 min · guest
**Steps:** In the sheet from S1 tap **Not now**. Reload the page.

**Expected:** the day stays, the address no longer has `together`, and the sheet doesn't open again. The **Plan it together** button under the day still opens it.

### S3. Without the box · 1 min · guest
**Steps:** In a new private window open the home page and tap an occasion, then **Plan your day** and **Show me my day**.

**Expected:** the heading over the occasions says "Or pick an occasion", and no sheet opens by itself.

### S4. By way of the ideas · 3 min · guest
**Steps:** In a new private window tap the box, tap an occasion, then **Or build your own from ideas**. Keep two ideas and tap **See my day**.

**Expected:** the day has the two you kept, and **Plan it together** opens by itself.

### S5. With the keyboard · 2 min · guest
**Steps:** On a laptop, press Tab until the box has a ring round it. Press Enter, then Tab.

**Expected:** a screen reader says a link: "Going with friends? Plan it together, vote on the stops, and each pay your own share. Pick an occasion to start." After Enter the page is at **Pick an occasion**, and Tab goes on to the kinds of occasion.

### S6. By way of Tell me · 3 min · guest
**Steps:**
1. In a new private window tap the **Going with friends?** box, then scroll up to the box at the top, type `a boat day on the lake` and send.
2. In the sheet change the words to `a day on the boat for my birthday` and send again.
3. Tap the first occasion, then **Show me my day**.

**Expected:** 3: the day appears and **Plan it together** opens by itself, as in S1.

## T. The organiser's reward (#1100, D493)

The gorge walk (`test-gorge-walk`) is GH₵235 a person. Two people and 25% stand in for eight and the whole place, so three testers are enough.

### T1. Switch it on · 3 min · sysadmin
**Steps:**
1. In System → Groups and split payment, find **The organiser's reward**. Try to save **People who have paid their own share** as 1.
2. Set it **On**, 2 people, 25%, with a reason, and save.

**Expected:** it starts Off, with 8 and 100%. 1: the box goes back to 2, the least it takes. 2: the review lists the three changes and says a booking keeps the reward it was made with.

### T2. The plan says so before anyone pays · 6 min · guest
**Steps:**
1. After T1, on Phone A plan **Anniversary or birthday** for 3 people on a Saturday or Sunday two weeks or more away, with the gorge walk as its only stop, and tap **Plan it together**.
2. On two more phones join by the link, and tap I'm coming on all three.
3. Open the link in a private window without joining.

**Expected:** 1: "25% off your place once two others have paid". 2: they read "25% off the organiser's place once two people have paid". No amount is given anywhere in it. 3: nothing about it.

### T3. The second share takes it off · 8 min · guest
**Steps:**
1. After T2, on Phone A book it, then **Split it**, equal shares.
2. On Phone A pay your share. Then pay on the second phone, and then on the third.

**Expected:** three shares of GH₵235. After Phone A pays, the line still says "Nobody has yet", with both dots empty: the organiser isn't counted. After the second phone: "One of two so far", the total still GH₵705. After the third: "25% off your place", the total GH₵646.25, the booking "Paid · waiting for a partner's yes" (the walk's partner answers each one), GH₵58.75 on its way back to Phone A, and the bar at the bottom reads GH₵646.25 for 3. The booking page has a row **The organiser's place** of −GH₵58.75.

### T4. A trip with no room for it · 4 min · sysadmin
**Steps:** Set the reward to 2 people and 100%. Make the plan from T2 again, for 3 people.

**Expected:** the plan says nothing about a reward: a whole place of GH₵235 is more than we make on the three. Set it back to Off, 8 and 100% after.

### T5. Two organisers · 3 min · guest
**Steps:** With T1's settings, make the plan from T2 and, on Phone A, make the second person an organiser under **Who's in**.

**Expected:** both read "25% off the place of whichever organiser books once two people have paid". Neither is told it is theirs until one of them books.

### T6. A cheaper day with no room for it · 10 min · sysadmin
**Steps:**
1. Set the reward **On**, 2 people, 25%. Make and book the plan from T2, and split it, with a deposit: use an occasion whose split is paid by deposit (Themes, **Status**). Pay all three deposits.
2. In Catalogue, set the gorge walk's price to GH₵215, and publish it.
3. Open the booking in the back office, tap **Change the date**, and pick the day after.
4. Try to move it without the last tick. Then tick **Keep today's price**. Then untick it, tick everything and move it.
5. Open the plan. Then put the walk's price back to GH₵235, and the reward to Off, 8 and 100%.

**Expected:** 3: "The plan promises the organiser a reward once enough people have paid, and the new day has no room for it", with a box to tick: **Move it, and the organiser gets no reward**. 4: the button stays grey without the tick; with the price kept, the message goes; then it moves. 5: "There is no longer money off a place on this trip. Its day changed since, and the new day's price has no room for it.", with no amount.
