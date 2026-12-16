# Senchi test plan: Test Lab

Tests for the Test Lab (D64) on the live site: sections A to E for testers and plans (#279), F to I for rounds, reports, review and pay (#280 to #282, once merged). Report failures by number.

*Moved word for word from its Claude Doc (first written 6 Dec 2026) on 16 Dec 2026 (#484, D156). Then changed by #484: 0.4, section D retired (pasting is gone), F's plan, G1, and section J added.*

## 0. Test data

1. Your sys-admin account, signed in on a laptop.
2. A second email address you can read that has no account on the site, for the tester. A Gmail alias works: `you+tester1@gmail.com`.
3. A phone with an authenticator app (Google Authenticator or Microsoft Authenticator), and a private browser window for the tester.
4. Nothing else: the plans load by themselves from the deployed files, including `smoke.md`, which sections F to I use (section J).

## A. Adding testers

### A1. Test Lab sits in the System menu and opens on Testers · 2 min · sysadmin
**Steps:** Open System.

**Expected:** **Test Lab** (flask icon) sits between Suggestions and Access Control. It opens on the **Testers** tab with "No testers yet."

### A2. Add a tester with a new email · 3 min · sysadmin
**Steps:** Add a tester: name `Test Tester One`, email the address from 0.2.

**Expected:** A green box: "Test Tester One is a tester", telling you to send them to `/forgot-password`. A row appears: status active, Two-step Not yet, Agreement Not signed, Devices None, MoMo None, Ready No.

### A3. Same email again is refused · 2 min · sysadmin
**Steps:** Add the same email again, in capitals.

**Expected:** Red message "Already a tester". No second row.

### A4. A sys-admin can't be a tester · 2 min · sysadmin
**Steps:** Add your own sys-admin email.

**Expected:** Red message "Sys-admins review reports, so they can't be testers".

### A5. Record the agreement date · 2 min · sysadmin
**Steps:** **Edit** the row, set **Agreement signed on** to today, **Save**.

**Expected:** The row shows today's date as YYYY-MM-DD. Ready is still No.

## B. The tester's first sign-in (private window)

### B1. Tester sets a password through Forgot password · 5 min · backoffice
**Steps:** Open `/forgot-password`, enter the tester's email, follow the link in the email and set a password.

**Expected:** The email arrives; the new password is accepted.

### B2. Tester lands on Test Lab and is asked for two-step sign-in · 3 min · backoffice
**Steps:** Sign in as the tester.

**Expected:** You land on **Test Lab**, "Hello Test Tester One.", with a box "First, turn on two-step sign-in" and the Two-step sign-in card showing Off. No devices or MoMo boxes yet.

### B3. Turn on two-step sign-in and continue · 5 min · backoffice
**Steps:** **Turn on**, scan the QR code with the authenticator app, keep the backup codes, type a code; then **Continue**.

**Expected:** The page now shows "Your rounds" (nothing assigned yet; no line about the agreement, since A5 recorded it), "Phones and laptops you test on" and "Mobile money for your pay".

### B4. Save a device and MoMo details; number stored as 0XXXXXXXXX · 4 min · backoffice
**Steps:** **Add a device**: Tecno or Infinix, model `Spark 20`, `Android 13`, browsers Chrome and Opera. MoMo: your name, number `+233 24 123 4567`, MTN. **Save**.

**Expected:** "Saved". Reload: the device is there and the number reads `0241234567`.

### B5. A wrong MoMo number is refused · 2 min · backoffice
**Steps:** Change the number to `12345`, **Save**.

**Expected:** Red message "MoMo number: 10 digits, like 024 123 4567". Reload: still `0241234567`.

### B6. Sign in again with password and code · 3 min · backoffice
**Steps:** Sign out, sign in again as the tester (password, then the app's code).

**Expected:** You land on Test Lab again, with your details.

## C. Status, pause and ready (your window)

### C1. The tester shows as ready · 2 min · sysadmin
**Steps:** Reload System → Test Lab.

**Expected:** The tester's row: Two-step On, Agreement today, Devices Spark 20, MoMo `MTN …567`, Ready **Yes**.

### C2. Pausing hides the tester's boxes · 3 min · sysadmin
**Steps:** **Edit** → Status **Paused** → **Save**. Then reload /lab in the tester's window.

**Expected:** Your row shows a grey "paused" badge. The tester sees only "Your Test Lab access is paused"; no device or MoMo boxes.

### C3. Making them active brings the boxes back · 2 min · sysadmin
**Steps:** Set Status back to **Active**; reload the tester's window.

**Expected:** The tester's boxes and saved details are back.

## D. Loading a test plan (your window, Test plans tab)

Retired: plans are no longer pasted. They load from the deployed files, `docs/test-plans/` (#484, D156); section J tests that. The section as it was:

Paste these four lines for D1:

```csv
A,A1,Open a lake day-out,5
A,A2,Keep then skip a stop,6
B,B1,Shape the day,8
C,C1,Edit a product price,10,backoffice
```

### D1. The CSV preview counts tests and minutes · retired
**Steps:** Plan name `Senchi test plan: smoke`, any `https://` link, paste the four lines.

**Expected:** Under the box: "4 tests in 3 sections, 29 minutes." **Load tests** is enabled.

### D2. Load a plan · retired
**Steps:** **Load tests**.

**Expected:** Green "4 added, 0 updated, 0 unchanged, 0 retired". Plans list: "Senchi test plan: smoke" as a link, "4 tests: A 2 · B 1 · C 1".

### D3. Load again: update and retire · retired
**Steps:** **Load again** beside it; paste the first three lines with A2's title changed to `Keep then skip two stops`; **Load tests**.

**Expected:** "0 added, 1 updated, 2 unchanged, 1 retired". The list shows "3 tests: A 2 · B 1".

### D4. A wrong test number is named and blocks loading · retired
**Steps:** Paste just `A,B9,Wrong`.

**Expected:** In red: `Line 1: test number "B9" should start with its section, like A1`. **Load tests** is greyed out.

### D5. Minutes over 240 are refused · retired
**Steps:** Paste `A,A1,Open,500`.

**Expected:** In red: "Line 1: A1 minutes should be a whole number from 1 to 240".

## E. Who can't get in

### E1. Signed out: /lab goes to sign-in · 2 min · guest
**Steps:** In a signed-out private window, open `/lab`.

**Expected:** The sign-in page.

### E2. A tester can't open System · 2 min · backoffice
**Steps:** As the tester, open `/admin/82brands/system/test-lab`.

**Expected:** Page not found.

### E3. A sys-admin who isn't a tester can't open /lab · 2 min · sysadmin
**Steps:** As yourself (a sys-admin, not a tester), open `/lab`.

**Expected:** Page not found.

### E4. End the test tester · 2 min · sysadmin
**Steps:** Afterwards: **Edit** the test tester → Status **Ended**.

**Expected:** The row shows "ended"; they can sign in but see only the paused message.

## F. Making a round (your window, System → Test Lab → Rounds)

Needs sections A to E done first: the tester from B with the Spark 20 (Chrome and Opera) and the plan "Senchi test plan: smoke" (`docs/test-plans/smoke.md`: A1 5 min, A2 6 min, B1 8 min), which loads by itself.

### F1. Make a round · 3 min · sysadmin
**Steps:** New round: name `Smoke round 1`, kind Full, what it tests `release 0.1.0`, due a week from today. **Make the round**.

**Expected:** It appears under Rounds ("0 assignments · 0 waiting · 0 accepted") and opens on the right with "Give a tester sections".

### F2. Only the phones a tester has are offered · 2 min · sysadmin
**Steps:** Choose the tester.

**Expected:** Phone and network offers exactly two: "Tecno or Infinix · Chrome · 3G or patchy" and "Android · Opera · 4G".

### F3. Assign two sections; load and coverage appear · 4 min · sysadmin
**Steps:** Tecno or Infinix, plan smoke, sections A and B (listed as "A (2)" and "B (1)"). **Assign**.

**Expected:** "2 assigned". Load: "0 h 19 min of 8 h 0 min a month". Coverage: rows A and B; Tecno column "0/2" and "0/1" in grey; iPhone, Samsung and Android Opera columns "0/2" and "0/1" in red; Laptop a dot.

### F4. Assigning again changes nothing · 2 min · sysadmin
**Steps:** Assign the same again.

**Expected:** "0 assigned, 2 already had".

### F5. Assign and remove an assignment · 3 min · sysadmin
**Steps:** Assign section A on Android · Opera · 4G; then remove that row with the bin.

**Expected:** Load goes to 0 h 30 min, then back to 0 h 19 min.

## G. Reporting tests (tester window; a phone is best)

### G1. The tester's round and sections · 3 min · backoffice
**Steps:** Open /lab.

**Expected:** Rounds tab: "Smoke round 1", due date and "release 0.1.0". "Section A · Tecno or Infinix · Chrome · 3G or patchy", "0 of 2 done", A1 (about 5 min) and A2 (about 6 min); then Section B with B1. Under each section's heading: "Senchi test plan: smoke, section A: Opening the planner. Tap a test for its steps and the exact result to expect."

### G2. The report page offers only the right phone and network · 3 min · backoffice
**Steps:** Tap A1.

**Expected:** "A1 Open a lake day-out", "On Tecno or Infinix · Chrome · 3G or patchy". Phone "Spark 20 (Android 13)"; Browser offers only Chrome; Network offers only 3G and Patchy; Build filled in like "0.1.0 …"; Minutes 5. **Send report** is greyed out.

### G3. A fail needs steps · 2 min · backoffice
**Steps:** Choose **Fail**, leave the steps empty.

**Expected:** Send stays greyed out.

### G4. Send a fail with a screenshot · 6 min · backoffice
**Steps:** Write three lines of steps, town `Kasoa`, speed `1.5`, network Patchy, minutes `7`, add one screenshot. **Send report**.

**Expected:** The thumbnail appears before sending. "Report sent", back on Rounds: A1 "Waiting for review", "1 of 2 done".

### G5. A sent report opens with its answers · 2 min · backoffice
**Steps:** Open A1 again.

**Expected:** Your answers and the screenshot are back.

### G6. Town and speed are remembered · 3 min · backoffice
**Steps:** Open A2: **Pass**, send.

**Expected:** Town `Kasoa` and speed `1.5` were already filled in. A2 waiting; "2 of 2 done".

### G7. An unfinished report stays on the phone · 3 min · backoffice
**Steps:** Open B1, choose Fail and type a line, then close the tab without sending; open B1 again.

**Expected:** Your unfinished answers are still there. Leave it unsent.

## H. Reviewing (your window, Review tab)

### H1. The review queue shows what's needed · 4 min · sysadmin
**Steps:** Open **Review**.

**Expected:** Waiting: 2 reports, A1 (fail) first, then A2 (pass). A1 shows "Asked for Tecno or Infinix · Chrome · 3G or patchy", "Tested on Spark 20, Android 13, chrome, patchy at 1.5 Mbps, Kasoa", "7 logged, 5 expected", the steps, and the screenshot (opens full size). Verified minutes 7, "at most 7"; GitHub with "Open a new issue" chosen.

### H2. Reject with a reason the tester sees · 3 min · sysadmin
**Steps:** On A1 type `Add the screen you saw after tapping Keep.` **Reject**.

**Expected:** "Rejected; the tester sees your reason". A1 moves to the Rejected filter. In the tester's window, A1 shows "Rejected: redo it" and, opened, your reason in red.

### H3. The tester sends it again · 2 min · backoffice
**Steps:** Tester: open A1 and **Send again**.

**Expected:** A1 is back in Waiting.

### H4. Accept as a repeat of an open issue · 3 min · sysadmin
**Steps:** A1: **Repeat of an open issue**, number `292`, **Accept**.

**Expected:** "Accepted; issue #292". Under Accepted: "7 verified minutes", "Issue #292 (repeat)".

### H5. Accept a pass with its verified minutes · 2 min · sysadmin
**Steps:** A2: verified minutes shows 6, "at most 6", and no GitHub choice (it passed). **Accept**.

**Expected:** Accepted with 6 verified minutes.

### H6. Open a new GitHub issue · 5 min · sysadmin
**Steps:** Tester: send B1 as a Fail with steps. You: **Open a new issue**, **Accept**.

**Expected:** Without the GitHub token (#283): red "GitHub isn't connected yet… (#283)" and B1 stays waiting. With the token: "Accepted; issue #n", and the issue on GitHub is titled "\[Test B1\] Shape the day: …", labelled bug and tester-report, with a link back.

## I. Pay, coverage and closing (expected figures are without H6)

### I1. The tester's pay for the month · 3 min · backoffice
**Steps:** Tester: **My pay**, this month.

**Expected:** Verified time 0 h 13 min; For time GH₵7.58; Bonus (0 new issues) GH₵0.00; Total GH₵7.58. Below, A1 "7 min logged, 7 verified" and A2 "6 min logged, 6 verified".

### I2. The payout list · 2 min · sysadmin
**Steps:** You: **Pay** tab, this month.

**Expected:** One line: the tester, their MoMo name, `0241234567 MTN`, 0 h 13 min, GH₵7.58, GH₵0.00 (0), GH₵7.58. All testers GH₵7.58.

### I3. The payout CSV · 3 min · sysadmin
**Steps:** **Download CSV**.

**Expected:** A file `test-lab-pay-<month>.csv`: a header row, then the tester's row ending `,0241234567,mtn,13,0,7.58,0.00,7.58`.

### I4. Changing the rate changes the list · 3 min · sysadmin
**Steps:** Rates: per verified hour `40`, **Save rates**; then set it back to `35`.

**Expected:** At 40 the line and total read GH₵8.67; back at 35, GH₵7.58.

### I5. Coverage after review · 2 min · sysadmin
**Steps:** **Rounds** → Smoke round 1.

**Expected:** Coverage A, Tecno: "2/2" in green. B, Tecno: "0/1" grey. Android Opera column red.

### I6. Close the round · 3 min · sysadmin
**Steps:** **Close the round**, then in the tester's window try to send B1 (its page still open).

**Expected:** The tester gets "This round is closed"; their Rounds tab, reloaded, says "No rounds for you yet".

## J. The master test plan in the app (#484, D156)

Plans live in the repository as `docs/test-plans/<area>.md` and load from the deployed files when the server starts. Your window is System → Test Lab → **Test plans**; the tester's window is /lab, with the round from F (still open, or make another the same way).

### J1. The plan, area by area · 3 min · sysadmin
**Steps:** Open the **Test plans** tab. In **Plan**, choose Test Lab.

**Expected:** "The master test plan" with **Load again from files**, then "On the test site now, not released yet" naming Test Lab: J (new). Below, "Senchi test plan: Test Lab", `docs/test-plans/test-lab.md` and its sections 0 and A to J in order. Section J has a yellow "New, not released" badge. Each test shows its number, title, minutes and access (guest orange, backoffice grey, sysadmin yellow).

### J2. A test's steps and expected result · 2 min · sysadmin
**Steps:** Tap E1.

**Expected:** It opens: **Steps** "In a signed-out private window, open `/lab`." and **Expected** "The sign-in page." side by side on a laptop, one under the other on a phone.

### J3. Retired tests stay, struck through · 2 min · sysadmin
**Steps:** Turn on **Show retired tests** and look at section D.

**Expected:** D1 to D5, struck through, each marked "retired", with no minutes or access. Turn it off: section D shows only its note.

### J4. Search every plan · 3 min · sysadmin
**Steps:** Type `forgot-password` in **Search every plan**.

**Expected:** The Plan list goes; "N tests found" with every test whose title, steps or expected result has the words, grouped by plan with its steps and expected result. Test Lab's A2 and B1 are among them. Type `E1`: every plan's E1. Clear the box: back to the Test Lab plan.

### J5. Load again from files · 2 min · sysadmin
**Steps:** Press **Load again from files**.

**Expected:** A green message: "N plans loaded: 0 added, 0 updated, M unchanged, 0 retired" (N and M are the plans and their live tests). Nothing on the page changes.

### J6. What the Test Lab has loaded · 2 min · sysadmin
**Steps:** Read **Loaded in the Test Lab** at the foot.

**Expected:** Each plan with its file, such as "Senchi test plan: smoke · docs/test-plans/smoke.md", "3 live tests: A 2 · B 1". A plan pasted before D156 with no file says "no file: loaded by CSV before D156, kept for its reports".

### J7. The tester reads the test data and the section · 3 min · backoffice
**Steps:** In the tester's window, open /lab.

**Expected:** Under Section A: "Senchi test plan: smoke, section A: Opening the planner. Tap a test for its steps and the exact result to expect.", then **Test data to set up first (section 0)**, closed; open it: "Nothing to set up: the planner's seeded lake day-out."

### J8. The tester reads the test on the report page · 3 min · backoffice
**Steps:** Tap A1.

**Expected:** Above "What happened", a card with **Steps**: "Home → tap the Lake day-out postcard → on its page tap **Plan your day** (the dashed box under the price)." and **Expected**: "`/plan/lake-day-out` opens in the occasion's colours with "Back to Lake day-out" at the top." The line under the title reads "On Tecno or Infinix · Chrome · 3G or patchy. Senchi test plan: smoke, test A1."

### J9. Only the tester's own tests · 2 min · sysadmin
**Steps:** Signed out, open `/api/admin/lab/plan-files`; then as the tester.

**Expected:** Signed out: 401. As the tester: 403. The tester's /lab never lists a sysadmin test.

