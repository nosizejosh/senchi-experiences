# Senchi test plan: reminders and offline

Tests for #246: **Remind me on this phone** on the booking page (D149), sign-ups and saves sent later when there is no signal (D150), and the offline page for a page the phone never kept (#235, D185). Report failures by number (B3, D2, E1).

*Moved word for word from its Claude Doc (first written 15 Dec 2026) on 16 Dec 2026 (#484, D156).*

## 0. Set up

### 0. Set up: push keys on staging; bookings T (trip in 2 days) W (balance in 2 days) G (guest) H (held); Android iPhone laptop · 15 min · sysadmin
**Steps:** On staging, once #246 is merged and deployed.

1. **Keys.** In PowerShell, run `npx web-push generate-vapid-keys`. In Railway, set `NUXT_PUBLIC_PUSH_KEY` (the public key), `NUXT_PUSH_PRIVATE_KEY` (the private key) and `NUXT_PUSH_SUBJECT` (`mailto:` and your email). Redeploy.
2. **Allowlist.** Add your email to `NUXT_MESSAGES_ALLOWLIST`, so staging pushes to your bookings and holds everyone else's.
3. **Phones.** An Android phone with Chrome; an iPhone on iOS 16.4 or later; a laptop with Chrome. Notifications allowed for Chrome in the phone's own settings.
4. **Booking T (trip soon).** A Lake day-out for 2, dated **2 days from today**, booked with your email and paid. Keep its booking link.
5. **Booking W (balance soon).** A booking with a deposit whose balance date is within 2 days (System → Payments test card, or move its balance date in Supabase), deposit paid, booked with your email. Keep its link.
6. **Booking G (a guest).** Like T, but booked with an email that is **not** on the allowlist.
7. **Booking H (held).** A booking you leave at checkout without paying.

Reminders go out at **seven minutes past each hour, from 08:00 to 20:00** Ghana time. A B test can take up to an hour to show.

## A. Turning reminders on

### A1. The reminders block shows on a booked trip without a prompt · 2 min · guest
**Steps:** Android, Chrome: open booking T's link, tab **The day**.

**Expected:** Under **Add to my calendar**: "Reminders on this phone", "A nudge two days before your trip, and before any balance is due. You don't need it to book or pay." and **Remind me on this phone**. No permission prompt yet.

### A2. Permission is asked only on the tap · 1 min · guest
**Steps:** Tap **Remind me on this phone**.

**Expected:** Only now the phone asks to allow notifications.

### A3. Allow: reminders on and Turn off shows · 1 min · guest
**Steps:** Allow.

**Expected:** "Reminders are on. I'll send one two days before your trip, and before any balance is due." The button becomes **Turn off reminders**.

### A4. Reload keeps Turn off · 1 min · guest
**Steps:** Reload the page.

**Expected:** Still **Turn off reminders**.

### A5. Laptop Chrome turns reminders on · 3 min · guest
**Steps:** Laptop, Chrome: open booking T's link and do A2 and A3.

**Expected:** The same as A2 and A3.

### A6. iPhone Safari tab says add to Home Screen first · 2 min · guest
**Steps:** iPhone, Safari tab: open booking T's link.

**Expected:** "On iPhone, add the app to your Home Screen first (Share, then Add to Home Screen), open it from there, and turn reminders on here." No button.

### A7. iPhone Home Screen app turns reminders on · 5 min · guest
**Steps:** iPhone: add the app to the Home Screen, open it from there, open booking T's link, tap **Remind me on this phone**, allow.

**Expected:** The prompt shows on the tap; then "Reminders are on" as in A3.

### A8. Blocked notifications show how to allow them · 2 min · guest
**Steps:** A fresh browser (another Android profile): open booking T, tap the button, choose **Block**.

**Expected:** "Notifications are blocked for this site. To get reminders, allow them in your browser's settings for this site." No button.

### A9. No block on a booking not paid · 1 min · guest
**Steps:** Open booking H (not paid).

**Expected:** No "Reminders on this phone" block.

### A10. No block on a past or cancelled trip · 2 min · guest
**Steps:** Open a booking whose trip day has passed, or a cancelled one.

**Expected:** No "Reminders on this phone" block.

### A11. No signal: try again message · 2 min · guest
**Steps:** Airplane mode on, then tap **Remind me on this phone** on booking W.

**Expected:** "No signal. Try again when you're back online." The button stays **Remind me on this phone**.

## B. Reminders arriving

The words below come from the code. The day, code and amounts are booking T's and W's own.

### B1. Trip reminder arrives with its words · 60 min · guest
**Steps:** After A3, wait for the next seven-past-the-hour run between 08:00 and 20:00.

**Expected:** On each phone that turned it on, one notification: **"Lake day-out is on Sat 19 Dec 2026"** (T's occasion and day), "Your day's plan, meeting time and directions are on your booking, SNCH-…" with T's code. If you turned it on the day before the trip: **"Lake day-out is tomorrow"**.

### B2. Tapping it opens the booking · 1 min · guest
**Steps:** Tap the notification.

**Expected:** T's booking page opens, signed in by its link, with no extra steps.

### B3. Balance reminder arrives with the amount and date · 60 min · guest
**Steps:** Turn reminders on for booking W (as A2 and A3). Wait for the next run.

**Expected:** **"GH₵X left to pay by Sat 19 Dec 2026"** (X = what is left on W, the day = W's balance date), "Pay the rest for SNCH-… to keep your booking." On the balance date itself: **"GH₵X left to pay today"**.

### B4. Tapping it opens the booking with Pay · 1 min · guest
**Steps:** Tap B3's notification.

**Expected:** W's booking page opens; **Pay** is there for the balance.

### B5. Each reminder goes once · 60 min · guest
**Steps:** Wait for the run after.

**Expected:** No second notification for T or W: each reminder goes once.

### B6. A guest's booking on staging is held · 60 min · sysadmin
**Steps:** Turn reminders on for booking G (not on the allowlist). Wait for a run.

**Expected:** Nothing arrives. In Supabase, `push_reminder` for G says `held`. The Railway log has "\[outbox\] push held, not sent" naming G's code, with no address.

### B7. Nothing left to pay: no balance reminder · 60 min · guest
**Steps:** Make a second booking like W, turn reminders on for it, pay its balance in full before the next run, then wait for that run.

**Expected:** No balance reminder for it (nothing is left to pay).

### B8. Reminder rows and the log hold no address · 5 min · sysadmin
**Steps:** In Supabase, open `push_reminder` and `activity_event` (kind `message`).

**Expected:** One row per reminder sent: booking, kind (trip or balance), date, status `sent`, phones. No email, phone number or push address anywhere in either.

### B9. Only between 08:00 and 20:00 · 5 min · guest
**Steps:** Check the time of each notification.

**Expected:** None before 08:07 or after 19:07 Ghana time.

## C. Turning off and limits

### C1. Turn off ends this phone for this booking · 2 min · guest
**Steps:** On the Android phone, booking T: tap **Turn off reminders**.

**Expected:** "Reminders are off on this phone." The button becomes **Remind me on this phone**. In Supabase, that phone's `push_subscription` row for T has `ended_why` = `off`, with the endpoint ended:… and empty keys.

### C2. Turning one booking off leaves another on · 2 min · guest
**Steps:** After C1, open booking W on the same phone (still on from B3).

**Expected:** Still **Turn off reminders**: turning T off left W on.

### C3. Each booking is turned on by itself · 2 min · guest
**Steps:** On a phone where only T is on, open booking W.

**Expected:** **Remind me on this phone**, not **Turn off**: each booking is turned on by itself.

### C4. A seventh phone is refused · 10 min · guest
**Steps:** Turn reminders on for one booking from 7 browsers or phones.

**Expected:** The 7th says "Reminders are on for 6 phones already. Turn one off first." Turning one of the 6 on again still works; turning one off makes room for the 7th.

### C5. Forgetting a guest clears their phones · 5 min · sysadmin
**Steps:** System → Guests and data: forget the guest of a past booking that had reminders on.

**Expected:** Forgetting works as before. In Supabase, its `push_subscription` rows say `ended_why` = `forgotten`, with the endpoint `forgotten:…` and empty keys.

### C6. No keys: no reminders block · 10 min · sysadmin
**Steps:** Remove the three `NUXT_PUSH_` settings in Railway and redeploy, then open booking T.

**Expected:** No "Reminders on this phone" block. Put the settings back after.

## D. Sent when the signal returns

Open the site once with a signal first, so the app's worker is on the phone.

### D1. Sign-up with no signal is kept on the phone · 3 min · guest
**Steps:** Android, Chrome: open an occasion that takes sign-ups (one not yet bookable). Airplane mode on. Fill in the sign-up with a new email, tick the box, send.

**Expected:** "No signal, so I've kept it on this phone." (also on a signal too weak to send) and "I'll send your sign-up for … as soon as you're back online, within a day. Opening the site again helps it go." No error.

### D2. It arrives when the signal returns (Android) · 3 min · sysadmin
**Steps:** Airplane mode off. Wait a minute.

**Expected:** In Supabase, `interest_signup` has the new email for that occasion, once.

### D3. It arrives after reopening the site (iPhone) · 5 min · sysadmin
**Steps:** iPhone, Safari: do D1, then airplane mode off and open the site again.

**Expected:** The same message in D1; the sign-up arrives after the site is opened again, once.

### D4. The same sign-up twice is stored once · 4 min · sysadmin
**Steps:** Do D1 twice with the same email, then go back online.

**Expected:** One `interest_signup` row for that email and occasion, not two.

### D5. A save with no signal is counted later · 3 min · sysadmin
**Steps:** Airplane mode on. Save an experience (the heart). Airplane mode off.

**Expected:** The heart stays filled. That day's save count for the experience goes up by one when the signal returns.

### D6. Booking with no signal is never queued · 3 min · guest
**Steps:** Airplane mode on. In the planner, try to book (**Book**, then hold).

**Expected:** The Book sheet's "No signal, so nothing was booked or paid" with **Try again**, as before. Back online, nothing is booked until you tap **Try again**.

### D7. Paying with no signal is never queued · 3 min · guest
**Steps:** Airplane mode on. On a booking page, tap **Pay**. Back online, wait.

**Expected:** Nothing is paid or opened by itself.

### D8. Queued sends expire after a day · 5 min · sysadmin
**Steps:** Leave D1 queued with airplane mode on for more than a day, then go online.

**Expected:** That sign-up never arrives: queued sends are kept for a day only.

### D9. A kept sign-up still arrives after the occasion's words change · 8 min · sysadmin
**Steps:** Do D1 on an occasion that is not open yet (Wellness reset). Leave airplane mode on. On a laptop, as sys-admin, System → Themes → that occasion → Edit: change its consent sentence, then Publish. Back on the phone, airplane mode off (iPhone: open the site again). (#493, D174)

**Expected:** The sign-up arrives, once. In Supabase its `consent_wording` is the sentence the phone showed before you published, not the new one. A new sign-up on the reloaded page stores the new sentence.

## E. The offline page

On a phone with the app's worker running: open the site once with a signal, then reload it, so the worker controls the page. The planner needs one change saved on the phone (E2). "A page you never opened" below means one the phone has not shown since the site was first opened on it: **Terms** (`/terms`) works.

### E1. A page you never opened says so · 4 min · guest
**Steps:** Android, Chrome, with a signal: open the site's home page. Turn on airplane mode. In the address bar go to the site's `/terms` page.

**Expected:** Not Chrome's "No internet" page. The page says **No signal right now.** with "Here's what's saved on your phone." under it, and a **Try again** button. The address bar still shows `/terms`.

### E2. It lists your saved plan and the pages kept · 5 min · guest
**Steps:** With a signal: open **Lake day-out**'s planner (`/plan/lake-day-out`) and tap **One more person** once, so a plan is saved on the phone. Turn on airplane mode, then go to `/terms` as in E1.

**Expected:** Under **Your plans** one card: **Lake day-out**, and under it the date you picked and the group size, for example "Sat 19 Dec · 3 people" (if you changed the stops, also how many, for example "· 3 stops"). Under **Pages I kept** the pages you opened, each by its title (pages the phone has kept for more than 7 days are not listed; a booking, a plan or a trail for more than 60), for example "Plan your lake day-out · Show Up And Go". The offline page does not list itself. Tap the plan card: the planner opens with no signal, with your change in it.

### E3. Try again · 3 min · guest
**Steps:** On the offline page (E1) tap **Try again** with airplane mode still on. Then turn airplane mode off and tap **Try again** again.

**Expected:** With no signal it stays on the offline page. With the signal back it loads the Terms page itself, with no extra tap.

### E4. A phone with no saved plan · 4 min · guest
**Steps:** In Chrome's site settings for the site, clear its storage. Open the site's home page with a signal, then reload it so the app's worker controls it. Turn on airplane mode and go to `/terms`.

**Expected:** **No signal right now.** with **Pages I kept** listing only the home page, by its title, and no **Your plans** heading (nothing was saved). With no home page kept either, the page says "Nothing saved yet. Open a page while you have signal and I'll keep it for next time." instead.

### E5. The back office and sign-in keep the browser's own message · 3 min · guest
**Steps:** With airplane mode on, go to `/signin`, then `/admin`.

**Expected:** Chrome's own "No internet" page for each, not the offline page: nothing from the back office or sign-in is ever kept on the phone.

### E6. It reads well and works with a screen reader · 5 min · guest
**Steps:** On the offline page with a plan and pages listed (E2), at a phone width and on a laptop: look at it, then turn on TalkBack or VoiceOver and move through it.

**Expected:** The heading is read first, then the line, **Try again**, **Your plans** and **Pages I kept**, each card as one link naming the plan or page. Text is easy to read, the buttons are easy to tap, and nothing is cut off at either size.

## F. System → Reminders: the timings as settings (#660, D274)

Defaults are the values above (two days, 08:00 to 20:00, and so on). Put every setting back to its default at the end (F8): other sections expect them. Saving needs two-step sign-in on your account.

### F1. The page and its defaults · 3 min · sysadmin
**Steps:**
1. In the platform organisation, open **System → Reminders**.

**Expected:** two cards. **Reminders and alerts**, fifteen settings, each with "Default …" under it: **Push reminders: days before the trip and a balance's day** 2 days (1 day to 7 days); **Push reminders go from** 08:00 (06:00 to 10:00); **…until before** 20:00 (18:00 to 22:00); **A split payer's last reminder, before the deadline** 3 hours (1 hour to 12 hours); **…at least this long after their first** 60 minutes (15 minutes to 180 minutes); **A split payer is reminded of the rest of their share, before the balance date** 7 days (3 days to 14 days); **…and once more** 1 day (1 day to 2 days); **An organiser can remind one payer once in** 6 hours (1 hour to 24 hours); **A partner's check counts as running out** 30 days (7 days to 90 days); **A check that ran out is still emailed up to** 3 days (1 day to 7 days); **An occasion's missing bundle item is emailed again after** 3 days (1 day to 14 days); **A company with a booking on credit is reminded, before the due day** 7 days (0 days to 30 days); **…and after the due day** 1 day (0 days to 14 days); **…from this time of day** 08:00 (00:00 to 12:00); **…the one after the due day still up to this many days late** 3 days (1 day to 7 days). **The trip on the day**, three: **A pick-up shows as late after** 15 minutes (5 minutes to 60 minutes); **A phone this close to the meeting place has arrived** 300 metres (100 metres to 2,000 metres); **The day ends this long after the last stop starts** 3 hours (1 hour to 12 hours). Each card says "Nothing changed" and **History (0)**.

### F2. Saving needs two-step sign-in and a reason · 4 min · sysadmin
**Steps:**
1. With two-step sign-in off, set **Push reminders: days before…** to 3, tap **Review and save**, write "Test" and tap **Save**.
2. Turn two-step sign-in on and save again with "Testing F2".

**Expected:** 1: "Not saved" and "Two-step sign-in required". 2: the review lists "Push reminders: days before the trip and a balance's day: 2 days → **3 days**"; then "Reminders and alerts saved", and History shows your name, "Testing F2" and the change. System → Activity has **rules.settings_changed** for rules.reminders.

### F3. Times are picked from a list; bounds hold · 3 min · sysadmin
**Steps:**
1. Open **Push reminders go from**.
2. Try to type 8 in **Push reminders: days before…**, 0 in **A split payer's last reminder** and 2,500 in **A phone this close to the meeting place**.

**Expected:** 1: a list of 06:00, 07:00, 08:00, 09:00, 10:00, nothing else. 2: each field stops at its bound (7, 1, 2,000); the metres go up and down in 50s.

### F4. The booking page says the days · 3 min · guest
**Steps:** With **days before** at 3 (F2), open booking T's link, tab **The day**, and tap **Remind me on this phone** (allow).

**Expected:** "A nudge three days before your trip, and before any balance is due." and then "Reminders are on. I'll send one three days before your trip, and before any balance is due."

### F5. The group page and the organiser's Remind follow the setting · 8 min · guest
**Steps:**
1. Set **An organiser can remind one payer once in** to 1 hour and **A split payer's last reminder** to 6 hours (reason "F5").
2. As an organiser of a shared plan with a split booking still collecting (Groups test plan's set-up), open the plan's **Who has paid**.
3. Tap **Remind** for a payer, then tap it again.

**Expected:** 2: "…anyone still owing 6 hours before the deadline… You can remind someone yourself every hour." 3: the second tap says they "had a reminder from the organisers in the last hour" and when you can remind them again (an hour after the first).

### F6. A partner's check runs out on the set days · 5 min · backoffice
**Steps:**
1. Set **A partner's check counts as running out** to 7 days (reason "F6").
2. As the host, add a check for a partner that runs out 20 days from today (files-and-trust test plan, B), and open Home and the partner's page.

**Expected:** the check shows as in date (not running out) on the partner's page, and Home's checks card doesn't list it. With the default 30 days it would show as running out.

### F7. A pick-up is late after the set minutes · 10 min · guest
**Steps:**
1. Set **A pick-up shows as late after** to 30 minutes (reason "F7").
2. On a trip day with a transfer and no driver taps (trip companion test plan's set-up), open the booking page 20 minutes after the pick-up time, then 30 minutes after.

**Expected:** at 20 minutes the Now card still shows the pick-up as usual; at 30 minutes it says "I haven't heard from your driver" with **Call**. The page follows the change within a minute without a reload.

### F8. Put them back · 2 min · sysadmin
**Steps:** Set every setting changed in F2 to F7 back to its default, with the reason "Back to defaults".

**Expected:** each card says "Nothing changed" when it matches the defaults, and History lists every change with its reason.

### F9. How was it? asked late, rating closed early · 6 min · sysadmin
**Steps:**
1. Find a paid booking whose trip ended 8 days ago (System → Bookings). Open its page.
2. In System → Bookings, **Ratings from guests**, set **A guest can rate a trip for** to 7 days (reason "F9"), and in System → Reminders set **…this long after the trip ends** to 7 days. Reload the booking's page.
3. Put both back: 30 days and 1 day.

**Expected:** after 1: **How was it?** is there, "Open until" 30 days after the trip ended. After 2: it is still there, "Open until" 14 days after the trip ended, 7 after the message went.
