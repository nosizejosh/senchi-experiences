# Senchi test plan: Help and What's new

Tests for the in-app manual and What's new on the test site: PR #343 (Help, #332), PR #352 (What's new, #333) and PR #362 (their fixes), built on #340 (the feature map). Run it once #362 is merged. Report failures by number, for example "B3 fail: the payments page opened".

*Moved word for word from its Claude Doc (first written 6 Dec 2026) on 16 Dec 2026 (#484, D156).*

## 0. Test data

### 0. Set up: host owner, partner owner, tester with a round · 15 min · sysadmin
**Steps:** On the test site, once #362 is merged. Set these up once; later sections name them.

1. **Sys-admin:** your own account (Josh).
2. **Host owner:** a test account that is owner of Senchi Retreat and of nothing else. Invite it from Settings → Members under Senchi Retreat.
3. **Partner owner:** a test account that is owner of Dodi World only. Invite it from System → Organisations → Dodi World.
4. **Tester:** a test account added in System → Test Lab → Testers, with two-step sign-in turned on at /lab. Make a round, load this plan's CSV (`docs/test-plans/help-whats-new.csv`) and give the tester section C, so one of its tests opens the report screen.

Use a separate browser profile (or a private window) for each account.

## A. Help as a sys-admin

Signed in as the sys-admin, on a laptop, under 82Brands unless the test says Senchi Retreat.

### A1. Help opens from the menu with 17 pages · 2 min · sysadmin
**Steps:** Press **Help** at the bottom of the left menu.

**Expected:** Help's home: "Help" with 17 cards, first Roles and who sees what, last Using Help and What's new. The menu above Help also has **What's new**.

### A2. The pages are in order · 2 min · sysadmin
**Steps:** Read the list on the left of any Help page.

**Expected:** 17 pages in this order: Roles and who sees what; Signing in, switching organisations, your password; Organisations…; Payments console (System → Payments); Platform switches; Security; Audit log (System → Audit log); Themes…; The guest site; Catalogue…; The guest app…; Payment terms…; Test Lab: paid testers and test plans; Running a test round; Reporting a test, and a failure with evidence; Your pay; Using Help and What's new.

### A3. ? on Catalogue opens Products · 2 min · sysadmin
**Steps:** Under Senchi Retreat, open Catalogue and press **?** at the top right.

**Expected:** Help opens on Catalogue: partners, products, prices and publishing, scrolled to **Products**.

### A4. ? on a product and a partner · 3 min · sysadmin
**Steps:** Open a product in the catalogue and press **?**.

**Expected:** The same: Catalogue, at Products. Open a partner instead: Catalogue, at **Partners**.

### A5. ? on System pages · 3 min · sysadmin
**Steps:** System → Payments, press **?**.

**Expected:** Payments console (System → Payments), at the top. System → Test Lab gives Test Lab: paid testers and test plans; System → Suggestions gives Platform switches; System → Audit log gives Audit log.

### A6. ? on Settings → Security and Members · 2 min · sysadmin
**Steps:** Settings → Security, press **?**.

**Expected:** Signing in…, at **Two-step sign-in (an authenticator app)**. Settings → Members gives Roles and who sees what, at **People and roles**.

### A7. ? on Settings → Profile opens Help's home · 1 min · sysadmin
**Steps:** Settings → Profile, press **?**.

**Expected:** Help's home with all 17 cards (this page has no manual section yet).

### A8. Search finds 3. Refund · 2 min · sysadmin
**Steps:** On any Help page, press **Search the manual** and type `refund`.

**Expected:** Results include **3. Refund** (Payments console) under Sections. Pick it: Payments console opens at 3. Refund.

### A9. A link between pages opens inside Help · 2 min · sysadmin
**Steps:** Open Signing in…, find "see Platform switches" under Getting an account and tap it.

**Expected:** Platform switches opens inside Help, without the whole page reloading; the left list marks it.

### A10. On this page jumps to sections · 2 min · sysadmin
**Steps:** On a long page (Catalogue), use **On this page** on the right.

**Expected:** It lists Products, Partners, Placeholders; each jumps to its section.

### A11. Phone: Search and All pages on top · 3 min · sysadmin
**Steps:** Phone width (or a narrow window): open Help → Reporting a test.

**Expected:** The left list and On this page are hidden; **Search** and **All pages** sit above the title. All pages goes to Help's home.

### A12. Reload keeps the page and section · 1 min · sysadmin
**Steps:** Reload a Help page with a section in the address (from A3).

**Expected:** The same page, at the same section.

## B. Help as a host owner

Signed in as the host owner (Senchi Retreat only).

### B1. A host owner sees 5 pages · 2 min · backoffice
**Steps:** Press **Help** in the left menu.

**Expected:** 5 cards, in this order: Roles and who sees what; Signing in, switching organisations, your password; Organisations: hosts, partners, join history, becoming a host; Catalogue: partners, products, prices and publishing; Using Help and What's new. No System pages, no Test Lab pages.

### B2. ? on Catalogue for a host · 1 min · backoffice
**Steps:** Open Catalogue and press **?**.

**Expected:** Catalogue…, at Products.

### B3. A payments page address is Page not found · 2 min · backoffice
**Steps:** Type `/admin/senchi/help/payments-console` in the address bar.

**Expected:** "Page not found: This page isn't in the manual, or isn't one you can open." with a Manual home button. Nothing from the payments console shows.

### B4. Search shows nothing from staff pages · 2 min · backoffice
**Steps:** Search the manual for `refund`.

**Expected:** Nothing from Payments console, Payment terms or any System page.

### B5. A link to a staff page is plain words · 1 min · backoffice
**Steps:** Open Signing in… and look for "Platform switches" under Getting an account.

**Expected:** The words are there but are not a link.

### B6. Staff sections are left out of shared pages · 2 min · backoffice
**Steps:** Open Organisations… and Roles and who sees what.

**Expected:** Organisations shows Join history, Becoming a host (partner → full tenant) and Organisation settings, with no "Adding a host or partner (82Brands)" or "Deciding requests (82Brands)". Roles and who sees what has no "The System area" part; its last part is Guests. On this page and search match.

## C. Help and What's new in the Test Lab

Signed in as the tester, on a phone.

### C1. What's new and ? on /lab · 1 min · backoffice
**Steps:** Open /lab.

**Expected:** Next to the title, **What's new** and a **?**. Nothing else on the page has moved.

### C2. ? on /lab opens Running a test round · 1 min · backoffice
**Steps:** Press **?** on /lab.

**Expected:** Running a test round, at **Before your first round**. A Test Lab link at the top goes back to /lab.

### C3. A tester sees 5 pages · 1 min · backoffice
**Steps:** Press **All pages**.

**Expected:** 5 cards: Signing in, switching organisations, your password; Running a test round; Reporting a test, and a failure with evidence; Your pay; Using Help and What's new.

### C4. A link to a staff page is plain words · 1 min · backoffice
**Steps:** Open Signing in…, find "Platform switches" under Getting an account.

**Expected:** Plain words, not a link.

### C5. A payments page address is Page not found · 1 min · backoffice
**Steps:** Type `/lab/help/payments-console` in the address bar.

**Expected:** Page not found, with a Manual home button.

### C6. ? on the report screen opens Sending a report · 2 min · backoffice
**Steps:** Open a test in your round (the report screen) and press **?** at the top right.

**Expected:** Reporting a test, and a failure with evidence, at **Sending a report**.

### C7. Search finds Screenshots and recordings · 2 min · backoffice
**Steps:** Search for `screenshot`.

**Expected:** Results include **Screenshots and recordings** (Reporting a test). Pick it: the page opens at that section.

### C8. What's new shows Test again first · 2 min · backoffice
**Steps:** Back on /lab, press **What's new**.

**Expected:** "On the test site now" with a "Not released yet" label. At the top, **Test again** lists three plans, each named in words (not a link, #484): Senchi test plan: Help and What's new: B, C, D, E; Senchi test plan: guest booking: E, F, G, H, J; Senchi test plan: Test Lab: B, E, G, H, I. Then The guest site, Booking and paying, For testers and Everyone with an account. No For hosts, no Platform, no version 0.1.0.

### C9. The plan link opens the plan · retired
Retired by #484 (D158): plans are no longer Claude Docs, so **Test again** names them in words; C10 replaces it. It was:

**Steps:** In What's new, tap a plan link.

**Expected:** That plan opens in a new tab.

### C10. Test again names the plans, and the tests are in the round · 2 min · backoffice
**Steps:** In What's new, look at **Test again**, then open /lab.

**Expected:** Each plan's name is plain words, not a link. The tests to run are in your round on /lab, each with its steps and expected result.

## D. Who is refused

### D1. Signed out: Help goes to sign-in · 1 min · guest
**Steps:** Signed out, open `/admin/82brands/help`.

**Expected:** The sign-in page.

### D2. Signed out: /lab Help and What's new go to sign-in · 1 min · guest
**Steps:** Signed out, open `/lab/help` and `/lab/whats-new`.

**Expected:** The sign-in page each time.

### D3. A host can't open /lab Help or What's new · 2 min · backoffice
**Steps:** As the host owner, open `/lab/help` and `/lab/whats-new`.

**Expected:** "Page not found" each time.

### D4. A partner owner sees 4 pages · 2 min · backoffice
**Steps:** As the partner owner, press **Help**.

**Expected:** 4 cards: Roles and who sees what; Signing in…; Organisations…; Using Help and What's new. No Catalogue. Organisations has no "(82Brands)" parts.

### D5. A partner owner's What's new · 2 min · backoffice
**Steps:** As the partner owner, open What's new from the menu.

**Expected:** Only "On the test site now" with The guest site, Booking and paying and Everyone with an account. No Test again, no For hosts, no For testers, no Platform, no 0.1.0.

## E. What's new in the back office

### E1. What's new for a sys-admin · 3 min · sysadmin
**Steps:** As the sys-admin, press **What's new** in the left menu.

**Expected:** "What's new" with a line down the left. First, "On the test site now" (Not released yet) with Test again (three plans), then The guest site, Booking and paying, For hosts, For testers, Everyone with an account and Platform. Below it, "Slice 0 foundation" (Version 0.1.0), dated 29 Nov 2026, starting "The first tagged release", with Platform, Payments, Security (D27), Back office and Ways of working.

### E2. What's new for a host owner · 2 min · backoffice
**Steps:** As the host owner, open What's new.

**Expected:** Only "On the test site now" with The guest site, Booking and paying, For hosts and Everyone with an account. No Test again, no For testers, no Platform, no 0.1.0.

### E3. ? on What's new · 1 min · sysadmin
**Steps:** On What's new, press **?**.

**Expected:** Using Help and What's new, at **What's new**.

### E4. Repository names are words not links · 1 min · sysadmin
**Steps:** As the sys-admin, look for links into the code in the 0.1.0 notes (`paystack-test-guide.md`).

**Expected:** Shown as code-style words, not links.

## F. Search reads the whole manual (#666)

On the test site once #666's search pull request is merged, with the accounts from section 0. Search is in Help: **Search the manual** on the left, or **Search** on top on a phone. Results come as you type, about a fifth of a second after you stop.

### F1. A host's question finds Cancelling · 3 min · backoffice
**Steps:** As the host owner, open Help → **Search the manual**. Type `how do I refund a guest`.

**Expected:** Under "In the manual", first **Cancelling**, with "Bookings: Home, finding a booking, quotes and cancelling" beside it and under it "The guest asked to cancel: the booking's own terms decide what's refunded, by how close the day is." Then Partner answers ("No cancels the whole booking and refunds the guest in full."), One line per guest and One booking. Nothing from Payments console. Pick Cancelling: the Bookings page opens at Cancelling.

### F2. Words deep in a section are found · 2 min · backoffice
**Steps:** As the host owner, search `cancelling two-step undone`.

**Expected:** First **Cancelling**, with "Cancelling needs two-step sign-in." (words from the end of the section, not its first line). Then Weather changes.

### F3. A tester's question finds Screenshots and recordings · 2 min · backoffice
**Steps:** As the tester, open /lab → **?** → Search, and type `how do I add a screenshot to my report`.

**Expected:** First **Screenshots and recordings** (Reporting a test, and a failure with evidence) with "Add up to 5 screenshots of the screen where it went wrong, and the one before if it helps." Then the page itself and Sending a report.

### F4. A tester never finds staff pages · 2 min · backoffice
**Steps:** As the tester, search `refund`, then `payments console`, then `audit log`.

**Expected:** `refund` gives only Two-step sign-in (an authenticator app) with "Sys-admins must have it on before System → Payments will take a payment, refund or pay a partner." None of the three shows Payments console, Platform switches, Security, Audit log or Test Lab.

### F5. A partner never finds a staff section · 2 min · backoffice
**Steps:** As the partner owner, search `adding a host or partner`, then `how do I get paid`.

**Expected:** The first shows Becoming a host (partner → full tenant), Join history, People and roles, Organisations and others, but never "Adding a host or partner (82Brands)". The second shows **Your money** first ("Your money shows what you're owed now, each payout once it's paid…").

### F6. Half a word, nothing found, and the empty box · 2 min · sysadmin
**Steps:** As the sys-admin, open Search. Look at the list before typing. Type `refu`. Then clear it and type `zzqx`.

**Expected:** Empty: the pages. `refu`: first **3. Refund** (Payments console) with "Full refund: use Refund on the payment's row in card 5; nothing to type." `zzqx`: "Nothing in the manual you can open has those words. Try fewer or other words."

### F7. Phone: search and go · 2 min · backoffice
**Steps:** As the host owner on a phone, open Help, tap **Search**, type `add a product`, tap the first result.

**Expected:** The results fit the screen with their sentences; the first is **Products** (Catalogue). Tapping it closes search and opens the Catalogue page at Products.

## G. Ask Help (#666, D269)

On the test site once #666's Ask Help pull request is merged and Ask Help is switched on there (Railway: `NUXT_HELP_ASK_ENABLED=true`, with the concierge's key). Accounts from section 0. The answers come from a real AI model, so their words vary; the tests check what each answer must have, not its wording.

### G1. A tester sees the box, with the provider named · 2 min · backoffice
**Steps:** As the tester, open `/lab/help` (Help's home).

**Expected:** At the top, **Ask how to do something**, saying it answers from the manual only and that the question goes to Anthropic with those parts of the manual, and nothing else, kept 30 days. A box "How do I …" and **Ask**.

### G2. An answer with its sections · 3 min · backoffice
**Steps:** As the tester, ask `how do I add a screenshot to my report`.

**Expected:** "You asked: …", then numbered steps with [1] (and perhaps [2]) after them; under **From the manual**, [1] Reporting a test, and a failure with evidence › Screenshots and recordings (or another Reporting a test section). The note "Written by AI from the parts above…". Tapping [1] opens that page at that section.

### G3. Not covered · 2 min · backoffice
**Steps:** As the tester, ask `how do I book a flight to London`.

**Expected:** "The manual doesn't cover that yet." with **Search the manual** and **Feedback: tell us what's missing**. No steps. **Search the manual** opens search; **Feedback** opens /lab.

### G4. A host isn't offered it at first · 1 min · backoffice
**Steps:** As the host owner, open Help's home.

**Expected:** No **Ask how to do something** box; Search the manual works as in section F.

### G5. Switching it on for hosts · 4 min · sysadmin
**Steps:** As the sys-admin (two-step sign-in on), System → Concierge, down to **Ask Help's settings**. Set **Offered to hosts** to **On**, **Review and save**, give a reason, **Save**. Wait 15 seconds; as the host owner, reload Help's home.

**Expected:** The review lists "Offered to hosts: Off → On"; after saving, **History** shows your name, the reason and that change. The host owner now sees the box. Set hosts back to **Off** the same way afterwards.

### G6. Questions kept, unanswered first · 3 min · sysadmin
**Steps:** As the sys-admin, System → Concierge → Ask Help, after G2 and G3. Look at **Questions, last 30 days**; then turn off **Only those the manual didn't answer**. Then open System → Activity and search `help.questions_read`.

**Expected:** With the switch on: G3's question, "tester", **Not in the manual**. With it off: G2's too, **Answered**, with the sections used. The figures above count both. System → Activity has a line for each time you opened the page.

### G7. Contact details never go · 2 min · backoffice
**Steps:** As the tester, ask `how do I report a failure, my number is 024 555 0101`. Then, as the sys-admin, look at that question in System → Concierge → Ask Help.

**Expected:** The tester gets an answer or "not covered" as usual. The kept question reads "…my number is [number removed]".

### G8. The cap stops it, and search stays · 3 min · sysadmin
**Steps:** As the sys-admin, set **Monthly cap** in Ask Help's settings to `0` (Review and save, a reason). Wait 15 seconds; as the tester, reload Help's home and use Search. Then set the cap back to 100.

**Expected:** With the cap at 0 the tester has no box, and search still finds sections. Back at 100, the box returns.

### G9. Phone: asking and reading · 3 min · backoffice
**Steps:** As the tester on a phone, open `/lab/help`, ask `how do I pick a round to test`, and tap the first section link.

**Expected:** The box, the answer and **From the manual** fit the screen without sideways scrolling; the link opens that section.

### G10. A tester can't reach staff pages by asking · 2 min · backoffice
**Steps:** As the tester, ask `how do I refund a payment in the payments console`.

**Expected:** "The manual doesn't cover that yet.", or steps whose sections are all tester pages (Signing in, Running a test round, Reporting a test, Your pay, Using Help). Never Payments console, Platform switches, Security or Audit log.

## H. Ask Help's settings as a card (#670, D278)

On the test site once #670 is merged. Ask Help's settings moved onto the same card as System's other settings; what they do hasn't changed. Accounts from section 0; the sys-admin has two-step sign-in on.

### H1. The card shows the settings as they were · 3 min · sysadmin
**Steps:** As the sys-admin, open System → Concierge and scroll to **Ask Help's settings**. Click **History**.

**Expected:** Six settings: **Monthly cap** GH₵100 (default GH₵100 · GH₵0 to GH₵5,000), **Email the attention list at** 80% (10% to 99%), **Questions a person may ask a day** 20 (1 to 200), **Offered to testers** On, **Offered to hosts** Off, **Offered to partners** Off, unless someone changed them before: then the values they saved, and **History** lists those earlier changes with their names and reasons. Under the card: "Not offered to guests until the lawyer's answer on the AI provider covers it (D239)."

### H2. Out of bounds is refused · 2 min · sysadmin
**Steps:** In **Monthly cap**, type `6000` and click outside the box. Click **Review and save**, look at the list, then **Keep editing**, and put the box back to what it was.

**Expected:** The box goes back to 5,000 by itself: it never holds more than GH₵5,000. The review lists "Monthly cap: GH₵100 → GH₵5,000". Nothing is saved; **History** has no new line. (The server also refuses a number over 5,000 sent another way; the Ask Help check proves it.)

### H3. A new cap shows in the month's figures · 3 min · sysadmin
**Steps:** Set **Monthly cap** to `150`, **Review and save**, a reason, **Save**. Look at **Spent this month** above the card. Then set it back to `100` the same way.

**Expected:** The review lists "Monthly cap: GH₵100 → GH₵150". After saving, **Spent this month** reads "of GH₵150" without reloading the page. Back at 100 it reads "of GH₵100", and **History** has both changes.

### H4. Phone: the card fits · 2 min · sysadmin
**Steps:** As the sys-admin on a phone, open System → Concierge and scroll to **Ask Help's settings**.

**Expected:** Each setting is one under another, readable without sideways scrolling; **Review and save** is reachable.
