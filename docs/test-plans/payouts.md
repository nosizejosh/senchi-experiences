# Senchi test plan: payouts

Dec 15, 2026 @Josh

Tests for the payout list, paying partners by hand or by Paystack transfer, and their monthly statements (#46, D124). Run them on staging, signed in to Back office → **Payouts**. Report failures by number (A3, C5).

*Moved word for word from its Claude Doc on 16 Dec 2026 (#484, D156).*

## 0. Test data

Set these up once. A stop is owed only after its day has passed, so make the bookings in 0.3 a day before you run section A.

| # | Set up | Why |
| --- | --- | --- |
| 0.1 | Your sys-admin account has two-step sign-in on (Settings → Security). Add a second person as an **owner** of Senchi Retreat with two-step sign-in, and a third as a **member** without it. | Marking paid needs an owner or admin with two-step sign-in; pay now needs a sys-admin with it. |
| 0.2 | In Railway (staging): `NUXT_PAYOUTS_ENABLED=true`, with Paystack's **test** secret key. Leave it `false` in production. | Pay now only shows when transfers are on. |
| 0.3 | In the planner, book a **Lake day-out** for **tomorrow** for 2 guests (it includes Dodi World's island cruise), and pay the deposit with Paystack's test mobile money. Call it booking **P1**. | Tomorrow it becomes a delivered stop. |
| 0.4 | Book another Lake day-out **10 days ahead** for 2 guests and pay the deposit (**P2**). Book a third **20 days ahead** and pay (**P3**). | Late and early cancellations for A3 and A4. |
| 0.5 | Note Dodi World's island cruise net rate in Catalogue → the product (the seed's estimate is GH₵350.00 a person). | The expected amounts below use it: change them if the rate differs. |

## A. The list: what is owed and what isn't

As the owner from 0.1, the day after P1's trip.

### A1. Build the list: a delivered stop on its partner's payout · 6 min · sysadmin
**Steps:** Payouts → **Build the list now**.

**Expected:** A message says how many stops joined how many payouts. **To pay** has one payout per partner on P1, coded PO-\<this Monday>-01, -02… Dodi World's shows 1 stop and GH₵700.00. **See the stops**: P1's code, the island cruise, 2 × GH₵350.00, GH₵700.00. The code opens P1.

### A2. Building again adds nothing · 1 min · sysadmin
**Steps:** Tap **Build the list now** again.

**Expected:** "Nothing new is owed". Every amount is unchanged.

### A3. A late cancellation: the partner keeps half · 5 min · sysadmin
**Steps:** Cancel P2 at the guest's request (Bookings → P2 → Cancel, the guest asked). Then **Build the list now**.

**Expected:** Dodi World's payout now has 2 stops and GH₵1,050.00. The new stop reads "… · cancelled late, keeps 50%", 2 × GH₵350.00, GH₵350.00.

### A4. An early cancellation keeps nothing · 3 min · sysadmin
**Steps:** Cancel P3 the same way, 20 days before its trip, then build.

**Expected:** No stop for P3 on any payout: with 14 days' notice or more the partner keeps nothing.

### A5. A full refund owes the partner nothing · 4 min · sysadmin
**Steps:** Book and pay a fourth Lake day-out for 10 days ahead, then cancel it with **Full refund** (the partner or the weather stopped the day), then build.

**Expected:** No stop for it: a full refund owes the partner nothing.

### A6. The total at the top · 1 min · sysadmin
**Steps:** Read the figure at the top of the page.

**Expected:** It is the total of everything under **To pay**, and the sentence counts the payouts.

### A7. The Monday list builds itself · 2 min · sysadmin
**Steps:** On the next Monday after 06:07, book nothing and open Payouts without building.

**Expected:** Any stop delivered by Sunday is already there: the Monday list built itself.

### A8. How long the oldest stop has waited · 2 min · sysadmin
**Steps:** Eight days after P1's trip, with Dodi World's payout still unpaid, read the line under it.

**Expected:** It ends "oldest from \<P1's date>, 8 days ago" in red, and a red line under the total says "1 payout has a stop waiting more than 7 days".

## B. Paying by mobile money and marking paid

As the owner from 0.1. No real money moves in these tests: type any reference.

### B1. A reference that is too short · 1 min · sysadmin
**Steps:** On Dodi World's payout tap **Mark paid**, type `MP12` and look at the button.

**Expected:** The field says "4 to 40 letters, digits, dots or dashes" and **Mark paid** stays grey.

### B2. Mark paid with the mobile-money reference · 2 min · sysadmin
**Steps:** Type `MM58233671` and tap **Mark paid**.

**Expected:** A message says the payout was marked paid. It leaves **To pay** and shows under **Paid** with today's date, "mobile money MM58233671" and GH₵1,050.00.

### B3. Marking paid twice · 2 min · sysadmin
**Steps:** Open the page in a second tab before B2, then after B2 tap **Mark paid** on the same payout in the old tab.

**Expected:** "This payout is already paid." Nothing changes.

### B4. The amount changed since the page opened · 4 min · sysadmin
**Steps:** With a payout open in one tab, cancel a booking late in another tab so a stop joins it, build, then mark it paid from the first tab without reloading.

**Expected:** "The amount changed since you opened the list. Look again before marking it paid." Reload: the new amount shows.

### B5. Mark paid needs two-step sign-in · 2 min · sysadmin
**Steps:** Turn two-step sign-in off for the owner and try **Mark paid** on another payout.

**Expected:** "Not done: Two-step sign-in required", and the payout stays owed. Turn it back on after.

### B6. What the log keeps · 1 min · sysadmin
**Steps:** System → Activity (as sys-admin), search the payout code.

**Expected:** A "payout.marked\_paid" entry with the amount. The reference is on the payout.

## C. Pay now by Paystack transfer, with the code

As a sys-admin with two-step sign-in, on staging with `NUXT_PAYOUTS_ENABLED=true` and Paystack's test key (0.2). You need an owed payout: book, pay and cancel late as in A3, then build. Paystack test mode sends no real money. The code goes to the business owner's phone (Josh). Pay now stops at GH₵20,000 a transfer; above that, pay by hand. With the test key it usually approves transfers itself, without texting a code. If no code box appears, skip C4 to C6.

### C1. Payouts switched off · 2 min · sysadmin
**Steps:** Open Payouts with `NUXT_PAYOUTS_ENABLED=false`.

**Expected:** A grey box: "Pay by mobile money, then mark it paid". No **Pay now** buttons, and no card for registering mobile money.

### C2. No mobile money registered yet · 1 min · sysadmin
**Steps:** With it `true`: on the owed payout, read the line under its buttons.

**Expected:** "Register their mobile money below to pay now." There is no **Pay now** yet.

### C3. Register a partner's mobile money · 3 min · sysadmin
**Steps:** In **Partner mobile money for pay now** tap **Register an account**. Choose the partner and MTN, type a name and Paystack's test mobile-money number `0551234987`, then tap **Register with Paystack**.

**Expected:** "Mobile money registered with Paystack". The partner reads **MTN ••• 987**, and **Pay now** appears on its payout. The whole number is not shown anywhere afterwards.

### C4. Pay now · 3 min · sysadmin
**Steps:** Tap **Pay now**, read the dialog, then tap **Send the transfer**.

**Expected:** The dialog names the partner and the amount. The payout shows **Waiting for the code** with a code box. If Paystack approved it at once, it shows **Sending**, then **Paid** after **Check with Paystack**.

### C5. A wrong code · 1 min · sysadmin
**Steps:** Type `000000` and tap **Approve the transfer**.

**Expected:** "Not done" with Paystack's reason. It still shows **Waiting for the code**.

### C6. A new code and approval · 3 min · sysadmin
**Steps:** Tap **Send a new code**, then type the code Paystack texts and approve.

**Expected:** "Code accepted". The payout shows **Paid** under **Paid** with "Paystack" and its reference.

### C7. The transfer in Paystack · 2 min · sysadmin
**Steps:** In Paystack's test dashboard → Transfers, find the transfer.

**Expected:** Its amount equals the payout's, and its reason reads "ShowUpGo payout PO-…".

### C8. An owner can't pay now · 2 min · sysadmin
**Steps:** As the owner from 0.1 (not a sys-admin), open Payouts.

**Expected:** **Mark paid** shows. **Pay now**, the code box and the mobile-money card don't.

## D. Monthly statements, PDF and CSV

After A and B. Use the month of P1's trip.

### D1. The PDF statement · 4 min · sysadmin
**Steps:** In **Monthly statement** pick Dodi World and P1's month, then tap **PDF**.

**Expected:** A PDF downloads named "Statement Dodi World \<month>.pdf". It opens with "Payout statement, \<month>", Partner: Dodi World, From: Senchi Retreat. Each stop of that month has a row: P1's stop shows its date, code, Island cruise, 2, 350.00, 100%, 700.00 and the paid date and reference from B2. The totals at the foot add up.

### D2. The CSV statement · 3 min · sysadmin
**Steps:** The same with **CSV**, opened in Excel or Google Sheets.

**Expected:** One row per stop, with columns date, booking, stop, what, units, unit\_rate\_ghs, partner\_keeps\_percent, amount\_ghs, payout, status, paid\_on and reference. Then rows for total owed, total paid and still owed. A late cancellation reads "Late cancellation" with 50.

### D3. No guest details in either · 2 min · sysadmin
**Steps:** Search both files for the guest's name or phone.

**Expected:** Neither file has them.

### D4. A month with no stops · 2 min · sysadmin
**Steps:** Pick a month with no stops.

**Expected:** Both files say "No stops on a payout this month" (PDF) or have only the header and zero totals (CSV).

### D5. The PDF on a phone · 2 min · sysadmin
**Steps:** Read the PDF on a phone.

**Expected:** The columns line up, and it reads as one or more A4 pages with "Page 1 of 1" or more at the foot.

## E. Who may do what

### E1. A member reads but can't pay · 2 min · sysadmin
**Steps:** As the member from 0.1, open Payouts.

**Expected:** The list, the stops and the statements show. There is no **Build the list now**, **Mark paid**, **Pay now** or mobile-money card.

### E2. Signed out · 1 min · sysadmin
**Steps:** Signed out, open `/api/host/senchi/payouts` in the browser.

**Expected:** 401.

### E3. The menu and Help · 1 min · sysadmin
**Steps:** As the owner, open the menu.

**Expected:** **Payouts** sits under Bookings. Its **?** opens Help → 18 Payouts.

### E4. No payouts for a partner-only organisation · 2 min · sysadmin
**Steps:** In a partner-only organisation's back office (if you have one), open the menu.

**Expected:** No **Payouts**.

## F. Affiliates

Affiliates paid on the list each month for the month before (#533, D228). You need an affiliate with earnings from last month: as a sys-admin, in System → Gift cards and codes → Affiliates add one (a person, no partner), then ask Josh (or the smoke test's data) for two completed bookings last month that came by its link, worth at least GH₵50 together. Call it **AF1**.

### F1. Last month's earnings on the list · 4 min · sysadmin
**Steps:** Payouts → **Build the list now**.

**Expected:** AF1's payout is under **To pay**, marked **Affiliate**, with the number of bookings and their total. **See the bookings** shows each booking code, "Affiliate share" and its amount. No booking from this month is on it.

### F2. Under the smallest payout, it waits · 3 min · sysadmin
**Steps:** With an affiliate whose last-month earnings total less than GH₵50, build the list.

**Expected:** No payout for it. System → Gift cards and codes → Affiliates shows the amount under "not on a payout yet".

### F3. Mark paid · 3 min · sysadmin
**Steps:** On AF1's payout, **Mark paid** with a reference such as MM-AFF-0001.

**Expected:** It moves to Paid with today's date and the reference. System → Gift cards and codes → Affiliates shows the amount as paid, and nothing on the payout list.

### F4. The affiliate's statement · 3 min · sysadmin
**Steps:** Monthly statement → pick "AF1 (affiliate)" and last month → **PDF**, then **CSV**.

**Expected:** The PDF starts "Affiliate:" with its name; each booking is one line, "Affiliate share", with its payout and "paid … by mobile money". The CSV has the same rows. No guest name or phone in either.

### F5. Pay now · 4 min · sysadmin
**Steps:** On staging with transfers on, give another affiliate a Paystack recipient code (System → Affiliates), build its payout, then **Pay now** and approve with Paystack's test code.

**Expected:** Before the recipient is set, Pay now isn't offered and the payout says to add it. After, it goes to Paystack, asks for the code, then turns Paid.

### F6. A host owner can't pay an affiliate · 2 min · sysadmin
**Steps:** Signed in as the owner from 0.1 (not a sys-admin), open Payouts with an affiliate's payout owed.

**Expected:** The affiliate's payout shows, with **See the bookings**, but no **Mark paid** or **Pay now**. Partners' payouts still have **Mark paid**.

### F7. An affiliate that is a partner · 4 min · sysadmin
**Steps:** Make Dodi World an affiliate (System → Affiliates, partner: Dodi World) with last month's earnings, and build the list. Then look at System → Taxes → Withheld for GRA after paying it.

**Expected:** A separate payout for the affiliate, marked **Affiliate**, beside Dodi World's partner payout. Any withholding uses Dodi World's kind and counts its year with its partner payouts; Withheld for GRA shows Dodi World once, as a partner.

### F8. A tour organiser on the list · 5 min · sysadmin
**Steps:** With a tour organiser who had a trip booked and over last month (Organisers F2), build the list. Tap **See the bookings** on their payout, then look at **Monthly statement** → them and last month → **PDF**.

**Expected:** One payout in their name, marked **Affiliate**. Each booking says "Share of a group trip". The PDF starts "Tour organiser:" with their name and lists booking codes, never a guest.

## G. Partners paid at checkout

On staging with payouts on (0.2), as a sys-admin with two-step sign-in, and withholding tax off (System → Taxes). Paystack must be on its **test** key. Dodi World's island cruise is GH₵350.00 a person net in the seed: change the amounts if yours differs.

### G1. The setting is off to begin with · 2 min · sysadmin
**Steps:** System → Payments → **Partner payouts**.

**Expected:** **Pay partners their share at checkout** is "Off: the Monday list pays them" and the wait is 24 hours.

### G2. Switch it on · 2 min · sysadmin
**Steps:** Choose **On: Paystack splits it to them**, save, give a reason, confirm.

**Expected:** Saved, and the change is in the card's history with your name and reason.

### G3. Set Dodi World's account and see its subaccount in Paystack · 6 min · sysadmin
**Steps:** Payouts → **Partner mobile money for pay now** → **Register an account** for Dodi World, with one of Paystack's test mobile-money numbers. Then look in the Paystack test dashboard under Subaccounts.

**Expected:** The card shows the network and the number's last three digits, never the whole number. Paystack has a subaccount named Dodi World. If the card says "Paid from the list only", Paystack refused the subaccount: report G3 with what System → Activity says went wrong on `payout.recipient_registered`.

### G4. A booking 3 days ahead pays the partner at checkout · 8 min · sysadmin
**Steps:** Book a Lake day-out for 3 days from now, 2 guests, keeping only stops that book at once (no "we ask the partner" stop). Pay it in full with Paystack's test mobile money. Open Payouts.

**Expected:** The guest pays the usual total. **Paid at checkout** lists Dodi World with the booking's code, GH₵700.00 and "Paid ahead of the day". The transaction in Paystack's dashboard shows the split. If it says "Check in Paystack" instead, report G4: Paystack's record came back in a shape we don't read.

### G5. No share on a deposit · 8 min · sysadmin
**Steps:** In Catalogue, give the island cruise its own cancellation terms: the partner keeps 100% from 0 days. Book the same day for 30 days ahead and pay the deposit. Open Payouts. Set the terms back afterwards.

**Expected:** Nothing new under **Paid at checkout**.

### G6. No share while a partner still has to answer · 6 min · sysadmin
**Steps:** Book 3 days ahead with a stop on request, and pay. Open Payouts.

**Expected:** Nothing new under **Paid at checkout** for this booking, even for its stops that book at once.

### G7. After the day, nothing is left to pay · 4 min · sysadmin
**Steps:** The day after G4's trip, tap **Build the list now**.

**Expected:** If G4 was Dodi World's only new stop, its payout goes straight to **Paid**, "by Paystack at checkout". If it joined others, the payout says how much went when the guests paid and what's left to pay, and **Mark paid** asks for the rest only.

### G8. A full refund comes off the next payout · 8 min · sysadmin
**Steps:** Book and pay another day 3 days ahead, then cancel it from its page with **Full refund**. Open Payouts, and look at both the refund and the split in Paystack's dashboard.

**Expected:** The share now says "Comes off their next payout", and within 5 minutes System → Payments lists it as money that needs attention. Write down in your report whether Paystack took the refund from our balance or from the partner's subaccount.

### G9. It came back · 3 min · sysadmin
**Steps:** On G8's share tap **It came back**, type what Paystack shows, confirm.

**Expected:** The share leaves the list, and nothing comes off Dodi World's next payout.

### G10. An owner can't settle a share · 2 min · sysadmin
**Steps:** Do this between G8 and G9: open Payouts as the owner from 0.1 while G8's share says "Comes off their next payout".

**Expected:** The owner sees the shares but no **It came back**, **It reached them** or **It never left**.

### G11. Switch it off again · 2 min · sysadmin
**Steps:** System → Payments → Partner payouts → Off, save. Book and pay a day 3 days ahead.

**Expected:** Nothing new under **Paid at checkout**. Shares already listed stay.

## H. Paying a host for its own stops

On staging with payouts on (0.2) and Paystack on its **test** key. Set up a host other than Senchi in System → Organisations (**Make host**, or approve an application) with one published experience of its own at GH₵250.00 a person that books at once, and its owner with two-step sign-in. Taxes off.

### H1. Before anything is owed · 4 min · sysadmin
**Steps:** System → **Hosts' payouts**. Look at the list and the **Paying hosts** card. Then **Open** the new host, set its own **Paying hosts** card to **On**, give a reason and save.

**Expected:** Every host but 82Brands is listed. **Paying hosts** at the bottom is "Off: paid another way", and the host's row says "Paid another way". After saving, its row says "Nothing owed · no payout account yet".

### H2. The host says where it is paid · 4 min · backoffice
**Steps:** As the host's owner, open Payouts. Under **Where we pay you** tap **Set it up**, type a name and one of Paystack's test mobile-money numbers, and save.

**Expected:** It shows the network and the last three digits only, ready at once.

### H3. A stop paid in full joins after its day · 8 min · sysadmin
**Steps:** Book the host's experience for tomorrow for 2 guests and pay in full. The day after the trip, open System → Hosts' payouts → the host → **Build the list now** → **See the stops**.

**Expected:** One payout marked **Own stops, paid by 82Brands** for GH₵500.00: the booking's code, 2 × GH₵250.00.

### H4. A booking with a balance waits · 6 min · sysadmin
**Steps:** Book it 30 days ahead for 2 guests and pay only the deposit. Ask Site to move the trip to yesterday, then build. The host must have been switched on (H1) yesterday or earlier.

**Expected:** The payout is unchanged. "1 of the host's own stops waits" names the booking: "the guest hasn't paid all of it yet".

### H5. The owner can't mark it paid · 1 min · backoffice
**Steps:** As the host's owner, open Payouts.

**Expected:** The payout shows, with **See the stops** but no **Mark paid** and no **Pay now**.

### H6. A refund since the list was built stops the payment · 5 min · sysadmin
**Steps:** After H3, refund GH₵1.00 of that booking in System → Payments. In Hosts' payouts, without building, tap **Mark paid**, type `TEST-H6` and confirm. Then **Build the list now**.

**Expected:** Refused: "A stop on … changed since the list was built". After building, the stop is GH₵499.00 (while the refund is still on its way, it waits instead: build again once Paystack has sent it).

### H7. Pay it by transfer · 6 min · sysadmin
**Steps:** Make another fully paid stop as in H3, build, tap **Pay now**, confirm, and type Paystack's code.

**Expected:** The amount shown is sent to the host's mobile money and the payout turns **Paid**. Paystack's test key may not ask for a code: then it is paid at once. Building again adds nothing for it.

### H8. Paid another way · 4 min · sysadmin
**Steps:** With a payout owed, open the host and set its **Paying hosts** card to **Off: paid another way**, with a reason. Build. Then set it back to On and build.

**Expected:** Off: the payout goes, and the host's row says "Paid another way". On: it doesn't come back, because its stops were over before today and count as paid another way. Other hosts don't change.

### H9. The host's statement · 2 min · backoffice
**Steps:** As the owner, Payouts → **Monthly statement** → **This host, for its own stops**, the month of H7, PDF and CSV.

**Expected:** From 82Brands, each stop with the booking code, the amount and when it was paid. No guest's name or number.

### H10. The page on a phone · 2 min · sysadmin
**Steps:** Open System → Hosts' payouts at phone width and open a host.

**Expected:** Everything can be read and tapped; only the stops' table scrolls sideways.

## I. What 82Brands charges a host

After H, with the same host switched on (H1), its experience at GH₵250.00 a person, taxes and withholding off. Set both charges back to 0 at the end. I6 needs Site to move a date in the test data.

### I1. Nothing by default · 2 min · backoffice
**Steps:** As the host's owner, open Payouts.

**Expected:** "82Brands charges nothing on your own stops." There is no card to change it.

### I2. A commission on new bookings only · 10 min · sysadmin
**Steps:** Book the experience for tomorrow for 2 guests and pay in full. In Hosts' payouts → the host → **What 82Brands charges a host**, set **Commission** to 10, with a reason. Book the same again and pay. The day after the trips, **Build the list now** → **See the stops**.

**Expected:** The first is GH₵500.00. The second is GH₵450.00 and says "Less 82Brands' 10% commission GH₵50.00".

### I3. Changing it leaves bookings alone · 3 min · sysadmin
**Steps:** Set the commission to 20 and build again.

**Expected:** Both stops are unchanged. The host's Payouts now says "82Brands keeps 20% of your own stops, before taxes. Each booking keeps the commission it was made under; a subscription starts, changes or stops with the next month."

### I4. Outside its limits · 1 min · sysadmin
**Steps:** In the commission box type 31 and leave the box.

**Expected:** It goes back to 30. Reload without saving.

### I5. The host's statement · 2 min · backoffice
**Steps:** As the owner, Payouts → **Monthly statement** → **This host, for its own stops**, the month of I2, CSV and PDF.

**Expected:** The CSV's last column, `commission_ghs`, is 0.00 for the first stop and 50.00 for the second. The PDF says "less 82Brands' 10% commission 50.00" under the second.

### I6. A subscription · 8 min · sysadmin
**Steps:** Set **Charge by** to **Subscription** at GH₵200 and build. Then ask Site to date that change, the day the host was switched on and the day it joined to before last month began. Build twice.

**Expected:** The first build charges nothing: it starts with the next whole month. After the dates move, the payout says "Subscription to 82Brands −GH₵200.00" and what is left to pay. **See the stops** names the month. The second build changes nothing.

### I7. In Reports · 2 min · backoffice
**Steps:** As the owner, Reports, last month to this month.

**Expected:** **Commission** has GH₵50.00 in the month of I2. **Subscription** has GH₵200.00 on last month's All occasions row.

### I8. Write off a month charged by mistake · 6 min · sysadmin
**Steps:** After I6, before that payout is paid, open the host in Hosts' payouts. Beside "Subscription, <last month>" press **Write off**. Try the button with no reason, then with a reason but no tick. Give both and press **Write it off**. Build the list again.

**Expected:** The button stays grey until there is a reason of 3 letters or more and the tick. Then the month says "GH₵200.00 written off" with your reason, and has no button. The payout has no "Subscription to 82Brands" line and is GH₵200.00 more to pay. Building again changes nothing. In the host's Reports, last month's **Subscription** is GH₵0.00.

### I9. A month already paid can't be written off · 3 min · sysadmin
**Steps:** With a second host set up as in I6, mark the payout that took the month paid. Open the host again.

**Expected:** The month isn't listed, so there is nothing to write off.

### I10. What the host sees · 2 min · backoffice
**Steps:** After I8, open Payouts as the host's owner.

**Expected:** The month says "GH₵200.00 written off", without the reason and without a **Write off** button.

### I11. A payout Paystack refused gives the month back · 6 min · sysadmin
**Steps:** As I6, with payouts on, **Pay now** on the payout with an account Paystack refuses, so it says "Paystack said no". Then **Write off** its month.

**Expected:** The payout is still to pay, without the "Subscription to 82Brands" line, and GH₵200.00 more.
