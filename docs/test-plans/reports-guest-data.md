# Senchi test plan: reports and guest data

Dec 15, 2026 @Josh

Tests for Back office → Reports (monthly totals by occasion) and System → Guests and data (a guest's copy, forgetting a guest) (#47, #348, D125), shared trip plans included (#515, D231). Run them on staging. Report failures by number (A2, C4).

*Moved word for word from its Claude Doc on 16 Dec 2026 (#484, D156).*

## 0. Test data

| # | Set up | Why |
| --- | --- | --- |
| 0.1 | Your sys-admin account with two-step sign-in on. A **member** of Senchi Retreat (no two-step sign-in needed). | Copy and forget need two-step sign-in; members read the totals. |
| 0.2 | A phone number and an email of your own that no booking uses yet (for example a second SIM). Call them **PH** and **EM**. | The guest you will find and forget. |
| 0.3 | Before booking, open Reports, set From and To to this month, and note the **All occasions** row's Bookings, Guests and Takings. | A starts from these. |
| 0.4 | In the planner, book an occasion for **tomorrow** with PH and EM as the contact, and pay the deposit with Paystack's test money (booking **G1**). Book a second one **30 days ahead** with EM only and pay (booking **G2**). Note what each payment was. | Bookings to find; G1 ends tomorrow. |
| 0.5 | On an occasion's page, ask to hear when it opens with PH, ticking both boxes (offers too). | A sign-up with consent. |

## A. Monthly totals and the CSV

As the member from 0.1, in Back office → **Reports**.

### A1. This month's totals rise by what was paid · 4 min · sysadmin
**Steps:** Set From and To to this month.

**Expected:** The **All occasions** row shows Bookings up by 2, Guests up by G1's and G2's guests, and Takings up by both payments, against what you noted in 0.3. Each occasion's row follows it.

### A2. Fees and kept add up · 3 min · sysadmin
**Steps:** Check the All occasions row by hand.

**Expected:** Paystack fees (est.) is 1.95% of Takings less **Of it, by bank transfer** and **Of it, by gift card**, to the pesewa. Kept equals Takings less Refunds, the fees, the taxes, Partners owed and Affiliates owed. A negative Kept is red.

### A3. The CSV for Money OS · 3 min · sysadmin
**Steps:** Tap **CSV** and open it in Excel or Google Sheets.

**Expected:** One row per month and occasion with the columns month, occasion, bookings, guests, takings\_ghs, refunds\_ghs, paystack\_fees\_est\_ghs, partners\_owed\_ghs, kept\_ghs, partners\_paid\_ghs, taxes\_ghs, affiliates\_owed\_ghs, affiliates\_paid\_ghs, by\_bank\_transfer\_ghs, host\_owed\_ghs, host\_paid\_ghs, commission\_ghs, subscription\_ghs and by\_gift\_card\_ghs, in that order. The `all` row matches the page. No names, phone numbers or emails.

### A4. Up to 24 months · 1 min · sysadmin
**Steps:** Set From to 24 months ago.

**Expected:** It still loads. 25 months shows "Could not load the totals".

### A5. From after To · 1 min · sysadmin
**Steps:** Set From after To.

**Expected:** **CSV** is grey and the table doesn't change.

### A6. The menu and Help · 1 min · sysadmin
**Steps:** Open the menu.

**Expected:** **Reports** sits under Payouts. Its **?** opens Help → 19.

### A7. A company's bank transfer counts · 5 min · sysadmin
**Steps:** Note the Team day-out row for this month and last month. On a team day-out on credit (companies and invoices, F4), record a transfer of GH₵5,000 received today (F6). Look at Reports. Reverse it, then record it again as received on the last day of last month.

**Expected:** Today's: this month's Team day-out row has Takings and **Of it, by bank transfer** up by GH₵5,000 and Paystack fees unchanged; Bookings up by 1 if nothing had been paid on it before. Reversed: back as it was. Recorded again: last month's Takings and **Of it, by bank transfer** are up by GH₵5,000 instead, and this month's aren't. The booking still counts in the month it was made.

### A8. A gift card spent has no Paystack fee · 6 min · sysadmin
**Steps:** Note this month's Takings, **Of it, by gift card** and Paystack fees for an occasion. Pay a booking of that occasion with a gift card (gift cards and codes, B1). Look at Reports, then at System → Gift cards and codes → **Gift cards** → **Monthly totals for Finance**.

**Expected:** Takings and **Of it, by gift card** are up by what the card paid; Paystack fees haven't moved. In the cards' totals, **Paystack fees (est.)** is 1.95% of **Sold**.

### A9. Home and Reports agree · 3 min · sysadmin
**Steps:** On Home, pick the 1st of this month to today. Compare **Money collected** with this month's All occasions **Takings** in Reports.

**Expected:** The same amount, to the cedi (Home shows whole cedis), a company's bank transfers included.

## B. Finding a guest and their copy

As the sys-admin, in System → **Guests and data**.

### B1. Find by phone; nothing in the address bar · 3 min · sysadmin
**Steps:** Type PH as 024 … and tap **Find**. Look at the address bar.

**Expected:** G1 is listed with its host, occasion, date, status and "terms" with the day you agreed. The sign-up from 0.5 shows its occasion, "agreed to be contacted \<date>, and to offers" and where it came from. The address bar has no phone number in it.

### B2. The same phone typed +233 · 1 min · sysadmin
**Steps:** Type PH as +233 … instead.

**Expected:** The same result.

### B3. Find by email in capitals · 1 min · sysadmin
**Steps:** Type EM in capitals.

**Expected:** G1 and G2. G2 is marked "still to come". A line says their bookings and sign-ups also carry PH, to search too.

### B4. Neither a phone nor an email · 1 min · sysadmin
**Steps:** Type `hello` and tap Find.

**Expected:** "Not found: Give a phone number or an email address".

### B5. Their copy needs two-step sign-in · 2 min · sysadmin
**Steps:** Turn two-step sign-in off, then tap **Download their copy**.

**Expected:** "No copy made: Two-step sign-in required". Turn it back on.

### B6. Download their copy · 3 min · sysadmin
**Steps:** Tap **Download their copy** again.

**Expected:** A file "Guest data \<today>.json" downloads. It holds G1 and G2 with their stops, payers, payments (with the amounts you paid) and receipts, and the sign-up with its consent. Its first lines say Paystack keeps its own record and partners kept details for at most 30 days.

### B7. The export in the log · 1 min · sysadmin
**Steps:** System → Activity, find "guest.exported".

**Expected:** It names G1's and G2's codes. No phone number or email anywhere in it.

### B8. A member can't open it · 1 min · sysadmin
**Steps:** As the member from 0.1, open `/admin/<platform>/system/guests`.

**Expected:** Not found: System isn't theirs.

### B9. A booking keeps its terms version · 3 min · sysadmin
**Steps:** Find PH (with #439 released on staging). Look at G1's grey line. Then open the file from B6.

**Expected:** The line ends "terms agreed \<the day you booked>, terms-2026-12-20-4a6668a8". In the file, G1 has "termsVersion": "terms-2026-12-20-4a6668a8" beside termsAgreedAt.

### B10. A sign-up keeps the sentence ticked and its version · 3 min · sysadmin
**Steps:** Still on PH, look under the sign-up from 0.5, and at its entry in the file.

**Expected:** A grey line shows, in quotes, the sentence beside the first tick on that occasion's page, word for word, then "Also send me occasional offers. (Optional)", then "· privacy-2026-12-15-3c0accd7" ("privacy-2026-12-15-cee40808" once #433 is on staging: it adds how long we keep details to the notice). The file's sign-up has the same in consentWording and consentVersion.

### B11. Older records say not recorded · 1 min · sysadmin
**Steps:** Find a phone or email you booked or signed up with before #439 reached staging.

**Expected:** Its booking says "terms agreed \<date>, version not recorded"; its sign-up says "Words not recorded (made before wording versions were kept)".

## C. Forgetting a guest

As the sys-admin, the day after G1's trip. It can't be undone: use only PH and EM (and EM2, made in C10).

### C1. Not while a trip is still to come · 2 min · sysadmin
**Steps:** Find EM.

**Expected:** **Forget this guest** is grey: "A booking is still to come (G2's code): forget them after the trip, or once it is cancelled."

### C2. Type FORGET to go ahead · 2 min · sysadmin
**Steps:** Cancel G2 with a full refund (Bookings → G2 → Cancel), wait until G2 shows Refunded (while the refund is on its way, forgetting stays grey), then find EM again and tap **Forget this guest**.

**Expected:** A dialog asks you to type FORGET. **Forget** stays grey until you do.

### C3. Forget by email · 1 min · sysadmin
**Steps:** Type FORGET and tap **Forget**.

**Expected:** "Forgotten: 2 bookings, 0 sign-ups and 0 shared plans no longer carry this. They also used +233… (PH): search that too." A yellow line under the search offers PH as a link.

### C4. The booking keeps everything but the guest · 2 min · sysadmin
**Steps:** Open G1 in Bookings.

**Expected:** The guest reads "Forgotten guest", with no phone or email. The stops, payments and history are all still there.

### C5. Searching again · 2 min · sysadmin
**Steps:** Find EM again, then PH.

**Expected:** EM finds nothing. Tap PH in the yellow line: it still finds the sign-up from 0.5, because that was made with PH only.

### C6. Forget the sign-up by phone · 2 min · sysadmin
**Steps:** Forget PH.

**Expected:** "Forgotten: 0 bookings, 1 sign-ups and 0 shared plans". Find PH again: nothing.

### C7. The totals don't change · 1 min · sysadmin
**Steps:** Open Reports for this month.

**Expected:** The totals are the same as in A1: forgetting changes no figure.

### C8. The forget in the log · 1 min · sysadmin
**Steps:** System → Activity, find "guest.forgotten".

**Expected:** One line for G1's code and one for G2's, and for each forget one marked **Only 82Brands** with how many bookings. No phone number, email or name.

### C9. How long guests are kept · 1 min · sysadmin
**Steps:** With #433 on staging, open System → Guests and data and read the second paragraph under the heading. Then open /privacy.

**Expected:** "Kept for 24 months: on the 1st of each month, guests whose last trip and last sign-up were before \<today's date 24 months ago> are forgotten the same way, unless they booked or signed up again. What was given before the months last changed keeps the months it was given under. Nobody is that old yet." The privacy notice has a section "How long we keep it" saying 24 months after your last trip or sign-up, removed at the next monthly clear-out.

### C10. An incident is in their copy · 6 min · sysadmin
**Steps:**
1. In **Trip days** → Settings, set "What we type about an incident…" to **On: in their copy, cleared at once**, with a reason.
2. Book a paid trip for tomorrow with a new email of your own, **EM2**. On its day, on the board, tap **Something's wrong** on a stop, **Complaint**, **Add a note**: "Test note". Close it: **Nobody**, "Test end".
3. System → Guests and data, find EM2 and **Download their copy**.

**Expected:** The booking in the file has "incidents": one, with "kind": "Complaint", the day, the stop, "Test note" under "notes" and "Test end" under "howItEnded". No name of whoever typed it.

### C11. Forgetting clears what was typed, at once · 4 min · sysadmin
**Steps:** The day after the trip, find EM2, tap **Forget this guest**, read the dialog, type FORGET. Then open the incident (Trip days → **What went wrong before**). Set the setting back to **Off**.

**Expected:** The dialog says "What our team typed about the incident on their trips is cleared; the kind, the day and whose doing it was stay." The incident is still listed, **Complaint** and **Nobody**, and its page shows no note and no words.

## D. Shared trip plans (#515, D231)

As the sys-admin. Use a Ghana mobile of your own (GP) that is on no booking or sign-up.

### D1. A plan is found by phone · 4 min · sysadmin
**Steps:**
1. On staging, plan any occasion for a date at least 2 days ahead, tap **Plan it together**, and start the shared plan with the first name "Abena" and GP (enter the SMS code). Add a comment on a stop, and tap **I'm coming**.
2. In System → Guests and data, find GP.

**Expected:** "Shared trip plans (1)": the occasion · the plan's date · "as Abena, an organiser" · "still to come", and under it "Joined <today> · 1 comment · 0 photos and clips in the album". No link code and no other member is shown. **Forget this guest** is grey: "A shared trip plan they are in is still to come: forget them after the trip. Before it, they can tap Leave this plan, which removes their name, number and comments at once."

### D2. Their copy holds their part of the plan · 2 min · sysadmin
**Steps:** Tap **Download their copy** and open the file.

**Expected:** `sharedPlans` has one entry: the occasion, the date, `firstName` Abena, `role` organiser, when they joined, `onTheList` with their name, the stops they skip and any note, and `comments` with your comment's words. No link code and no other member's name or number.

### D3. Forget after the trip · 3 min · sysadmin
**Steps:**
1. The day after D1's plan date, find GP again and tap **Forget this guest**. Read the dialog, type FORGET and tap **Forget**.
2. Open the shared plan's link on the phone that started it.

**Expected:** the dialog says their details are also cleared "from 1 shared plan, where they become "Guest" and their comments are emptied". The toast says "Forgotten: 0 bookings, 0 sign-ups and 1 shared plans no longer carry this." Finding GP again shows "Nothing matches that phone number or email." The phone can no longer act in the plan as Abena (no votes or comments); anyone else in it sees "Guest" where Abena was, and the comment is gone.

### D4. The forget in the log · 1 min · sysadmin
**Steps:** System → Activity, find the newest "guest.forgotten".

**Expected:** it is marked **Only 82Brands** and says 1 plan and no bookings, with no phone number, name or link code.

### D5. Forgetting destroys the photos and clips they added to an album · 8 min · sysadmin
**Steps:**
1. On staging, a shared plan whose trip was **yesterday** (Josh moves the shared plan's own dates, `group_plan.on_date` and `ends_on`, if needed), with "Abena" on GP and a second member on another phone. Each opens **Memories** from the group page. Abena adds 2 photos and taps **Remind me on this phone in a year**; the second member adds 1 photo, and Abena hearts it.
2. In System → Guests and data, find GP. Then, before forgetting, Abena adds a third photo. Tap **Forget this guest**, type FORGET and tap **Forget**.
3. Find GP again and forget.
4. Open the album on both phones.

**Expected:** step 2's plan line ends "· 2 photos and clips in the album"; forgetting after the third photo is refused: "What matches changed since you looked. Search again before forgetting." In step 3 the line says 3, the dialog adds "The 3 photos and clips they added to their trips' albums are destroyed for good, for everyone in the group", and the toast ends "and the 3 photos and clips they added to albums are destroyed." (one photo reads "and the photo or clip they added to albums is destroyed") The second member's album no longer has Abena's photos (theirs stays, with no heart); Abena's phone shows "This album has ended".

### D6. Each destroyed photo in the log · 2 min · sysadmin
**Steps:** System → Activity, find the newest "memory_removed_guest_forgotten" entries and the newest "guest.forgotten".

**Expected:** one "memory_removed_guest_forgotten" per photo, each by you, because a guest was forgotten; no phone number or name. The "guest.forgotten" line says 3 photos.

### D7. A surprise's guest of honour is found by their number · 4 min · sysadmin
**Steps:**
1. On staging, on a shared plan whose trip is at least 2 days ahead, an organiser taps **Make it a surprise** for "Kojo", with the teaser "Keep Saturday free", "Something blue" to wear and a Ghana number of yours (GH) that is on no booking, sign-up or plan.
2. In System → Guests and data, find GH. Tap **Download their copy** and open the file.

**Expected:** "Surprises for them (1)": the occasion · the plan's date · "for Kojo, the guest of honour" · "still to come", and under it "The organisers gave their number, kept only as a keyed hash · 0 photos and clips in the album". No code, no organiser's name or number, and not the teaser. **Forget this guest** is grey: "A surprise for them is still to come: forget them after the trip, or the organisers can turn the surprise off." The copy's `surprisesForThem` has the occasion, the date, `firstName` Kojo, `whatTheirLinkSaid` "Keep Saturday free", `whatToWear` "Something blue", `clues` with any clue the organisers wrote, and a line about their number; no code and no one else.

### D8. Forget the guest of honour after the trip · 5 min · sysadmin
**Steps:**
1. Josh moves D7's plan to yesterday. An organiser invites Kojo to the album (Memories, section H) on GH's phone, and Kojo adds a photo.
2. Find GH again, tap **Forget this guest**, read the dialog, type FORGET and tap **Forget**.
3. Open Kojo's `/s/` link and the album on GH's phone. As the organiser, open the group page.

**Expected:** step 2's line says "1 photo or clip in the album" and the dialog adds that the surprise is cleared from its plan "(their first name, the organisers' words and their number's hash), as when organisers turn it off" and that the 1 photo or clip is destroyed. The `/s/` link says it's gone; the album on GH's phone shows "This album has ended" and the photo is gone for the organiser too. The plan is no longer a surprise. Finding GH again finds nothing.

## E. How long data is kept, as settings (#664, D282)

As the sys-admin, with two-step sign-in on. Worked out with `scripts/retention-rules-check.mjs` on the production build, 24 Dec 2026. Do E4 last: other sections expect the defaults.

### E1. The card and its defaults · 2 min · sysadmin
**Steps:** Open System → Guests and data and find **How long data is kept**.

**Expected:** ten settings, each with "Default …" and its range under it: guests' names, phones and emails 24 months (12 months to 36 months); a group's album 13 months (13 months to 24 months); a shared plan's names, numbers and comments 60 days (30 days to 180 days); a booking's link and trip card 60 days (30 days to 180 days); a booking's link for at least 14 days (7 days to 60 days); the AI helper's conversations 30 days (7 days to 60 days), with "One from WhatsApp is kept 30 days at most, and never longer than its chat there." under it; a tester's screenshot not sent with a report 2 days (1 day to 14 days); a tester's screenshots after the review 60 days (30 days to 180 days); a business a scout found 12 months (3 months to 24 months); a business that said no to a scout 6 months (1 month to 12 months).

### E2. A change is a new privacy notice · 4 min · sysadmin
**Steps:**
1. Open `/privacy` and note the version at the end of **How long we keep it**.
2. In the card set guests to 12 months and the AI helper's conversations to 10 days. Press **Review and save**, read the box, give a reason and save. Wait a minute.
3. Reload `/privacy` and System → Guests and data.

**Expected:** 1: "This is version privacy-" with a date and 8 letters and digits. 2: the box lists both changes, says "New bookings, sign-ups, plans, conversations, screenshots and prospects follow it; what was given before keeps its period.", and warns that saving publishes a new version of the notice and that what goes can't be brought back; **Save** is grey until there is a reason. 3: the notice says 12 months after your last trip or sign-up and 10 days after your last message, and its version is the old one with 8 more letters and digits. The page's second paragraph says "Kept for 12 months".

### E3. What was given before keeps its period · 3 min · sysadmin
**Steps:** After E2, find a guest who signed up or booked before it (C's G1 or a new sign-up made earlier). On a phone, open an album or booking link made before E2, if you have one.

**Expected:** nothing is forgotten or closed by the change: the guest is still found, the album says the same day as before, and the link opens. **Nobody is that old yet** still shows.

### E4. Put the defaults back · 2 min · sysadmin
**Steps:** Set guests to 24 months and conversations to 30 days, and save with "Back to defaults". Wait a minute and reload `/privacy`.

**Expected:** the notice says 24 months and 30 days, and its version is the one noted in E2. The card's history shows both changes with your name and reasons; System → Activity has two **rules.settings_changed** for `rules.retention`.

## F. Plan it with your group, counted (#320, D293)

A booked trip (deposit paid) for one occasion, its booking page open on a phone; and Back office → **Reports** as a member of Senchi Retreat, From and To set to this month. Note the occasion's **Taps** first (no row means 0).

### F1. A tap adds one · 3 min · sysadmin
**Steps:** On the booking page tap **Plan it with your group** once and close WhatsApp or the share sheet without sending. Reload Reports.

**Expected:** The occasion's Taps is up by exactly 1. The text above the table says only the number is kept. No booking code, name or phone number is shown.

### F2. A double tap counts once; a later tap counts again · 3 min · sysadmin
**Steps:** Tap the button twice quickly. Reload Reports. Wait 15 seconds, tap once more and reload.

**Expected:** Up by 1 after the double tap, and by 1 more after the later one. Sharing opens each time.

### F3. Another occasion has its own row · 5 min · sysadmin
**Steps:** Do E1 with a booking for a different occasion.

**Expected:** Its own row goes up by 1; the first occasion's doesn't change. Within a month the most tapped occasion is first.

### F4. Months with none, and the CSV · 2 min · sysadmin
**Steps:** Set From and To to a month before this was released. Then set them back and tap **CSV**.

**Expected:** "No taps in these months." The CSV has the same columns as before (A3): no taps in it.

### F5. Opening the page isn't a tap · 1 min · sysadmin
**Steps:** Reload the booking page three times without tapping the button. Reload Reports.

**Expected:** Taps doesn't change.
