# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections testers should run again: one line per plan naming its file, `- [Senchi test plan: payouts](test-plans/payouts.md): A, F (new)`, and only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections (D159).
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

**A new name: Show Up And Go** <!-- for: everyone -->
- The site is now called Show Up And Go, or ShowUpGo in texts and under the icon on your phone. Senchi Retreat keeps its name, and bookings, links and gift cards work as before (#870, D355).
- A new logo in the header, and a new icon for the app on your phone: a G, and a location pin landing beside it like an exclamation mark. A phone that already has the app may keep the old icon until you add it again (#917, D385).
- Memories and the privacy notice say more exactly who can open your group's album: only the group, not our team, the host or our partners (#873, D358).
- A thank-you gift card for sending a friend now comes from Show Up And Go, and partners' payouts read "ShowUpGo payout" on their statements (#873).
- When WhatsApp is on, every message says it's from Show Up And Go (#884).
- Two-step sign-in: a new entry in your authenticator app is called ShowUpGo; the one you have keeps working (#870).
- **Retest:**
  - [Senchi test plan: guest booking](test-plans/guest-booking.md): M (new)
  - [Senchi test plan: planner](test-plans/planner.md): X (X1 changed)
  - [Senchi test plan: back office](test-plans/back-office.md): S (S1, S2 new)
  - [Senchi test plan: memories](test-plans/memories.md): A (A1), G (G1), H (H2)
  - [Senchi test plan: WhatsApp](test-plans/whatsapp.md): B (B1 to B3, B8, B9), D (D5)

**The platform's name is a setting**
- Railway: set `NUXT_PUBLIC_BRAND_NAME` and `NUXT_PUBLIC_BRAND_SHORT`, and delete `NUXT_APP_NAME` and `NUXT_PUBLIC_APP_NAME`, which work for one more release. Receipts and booking messages wait if no name is set; `/api/health` says `brand` (#870, D355). Plan: back office, S3, S4 (new, sys-admin).

**Changing a booking's date** <!-- for: tester, host -->
- When a car, a group or a room now takes fewer people than when it was booked, moving the booking books the new number as well as pricing it, and tells you before you move it. If the new day hasn't room for that many, it says so and nothing changes (#809, D348).

**Weather messages on WhatsApp**
- With WhatsApp on, a weather warning, a move's answer or a change's step already sent is handled once, not looked at again every minute (#817, D349).

**Reminders to pay a share, on WhatsApp**
- With WhatsApp on, someone sharing a bill who only gave a phone gets the last reminder before the deadline too, and an organiser's **Remind** keeps its gap (6 hours by default) and really goes the next time. If nothing can reach someone's number, the organisers are told so (#830, D373). Plan: Groups, K12 (new, sys-admin).

**Companies on credit** <!-- for: tester, host -->
- Money on its way back to a company on credit counts as owed again at once: its invoice, the pay link, the reminders, the booking page, the message staff send and the company's Trips now say what its credit already said (#844, D342). A booking already Paid goes back to confirmed until the company pays it again, and is Paid again if the refund fails (#899). Plan: companies and invoices, F14 and F15 (new, sys-admin).

**Bookings on credit that Finance settles by hand**
- After a cancellation settled by hand, sys-admins can record on the Company card what Finance paid back by bank and any charge the company paid by bank. Both then count in the monthly totals. The partners' and host's shares of a charge paid only by bank still come off Kept by hand (#801, #921, D369). Plan: companies and invoices, J11 (new).

**Affiliates and friends' codes** <!-- for: everyone -->
- When part of a trip is refunded, what an affiliate earns on it, and the gift card for sending a friend, now fall in proportion to what was kept. A trip refunded in full earns nothing, even if something ordered in the flat was kept. Sys-admins can keep either whole in System → Gift cards and codes → Settings. A trip a company paid by bank transfer now earns too (#845, D367). Plan: gift cards and codes, G6, G7, G8, H5 and H6 (new, sys-admin).

**Home and Reports** <!-- for: tester, host -->
- **Money collected** on Home now counts companies' bank transfers too, so it is the same as Takings in Reports (#802, D370).
- Reports no longer counts a Paystack fee on trips paid with a gift card, and shows how much of Takings came by gift card, last in the CSV (#802).
- **Retest:**
  - [Senchi test plan: back office](test-plans/back-office.md): G (G1, G2)

**82Brands' figures**
- Gift cards' monthly totals have Paystack's fee on the cards sold, last in the CSV. Add it to Reports' fee for the whole of it (#802, D370). Plan: reports and guest data, A8, A9 (new, sys-admin); gift cards and codes, I2.
- **Our margin** on 82Brands' Home counts the commission and subscription hosts are charged, once one is above 0 (#807). Plan: back office, M11 (new, sys-admin).

**Your group's plan after you book** <!-- for: everyone -->
- Once your group has booked, its plan shows the times that were booked, and a stop the weather moved or swapped shows where it went, with its comments (#753, D340). Plan: Groups, P new (sys-admin).

**Tell me when** <!-- for: everyone -->
- Asked to hear when an occasion opens? You're told once it can be booked: on WhatsApp when that's on, or by text or email (#715, D339).

**Weather answers on WhatsApp** <!-- for: tester, host, partner -->
- When WhatsApp is on, a partner answers a guest's move or change for the weather with one tap on Yes or No (#715).
- A shared plan's code comes by WhatsApp when it's on; a second one always comes by text (#715).

**Alerts and openings**
- Set `NUXT_ATTENTION_PHONES` to get the money, Today, licence and occasion alerts on your phone, by WhatsApp or text. Nothing goes until it is set (#715).
- An hour after an occasion becomes Bookable with booking open, everyone waiting for it is told. System → Reminders → WhatsApp messages has the wait and the switch (#715).

**Ordering in your flat** <!-- for: everyone -->
- Changed your mind? Move or cancel what you ordered yourself, until 2 hours before by default. Your money goes back by itself (#724, D338).
- A gift card can pay for an order, if it covers all of it (#724, D337).
- When your company pays for your stay on credit, order from the card in your flat and it goes on the company's bill (#723, D336).

**Orders in your flats** <!-- for: tester, host -->
- An order a guest moves comes back as New at its new time; one they cancel is listed on Today, so nobody makes it. Your phone gets a notification for both (#724).
- Guests on a company's credit can order: Today says it's on the company's bill, and the company's invoice is replaced with the orders on it the morning after they leave. Settings → Booking rules sets how much a stay can put on it, GH₵1,000 by default (#723).
- A company's booking with orders its guest paid for no longer says its invoice is out of date (#723).
- A weather change on a stay with orders no longer marks it paid while something is still owed (#772).

**Splitting a booking** <!-- for: tester, host -->
- Each person who pays a share gets their receipt, and a share paid twice goes back by itself. In 0.7.0 both stopped: the payment was recorded and nothing after it ran (#771).
- In a group paying in shares, an order from the flat is no part of anyone's share when a weather change makes the day cheaper or dearer, so each gets back, or pays, the right amount. Only where System → Weather lets such a group keep its day dry (#776).

**System → Concierge**
- **Messages in one conversation** above 40 now works: the 41st message was failing with an error (#714).

**Guest pages' spacing** <!-- for: tester, host -->
- The album, guest help and the treasure trail now show the spacing and line settings they were meant to have; some had done nothing (#722).

**A stay or product the host runs itself** <!-- for: everyone -->
- "Run by" and "Who runs this" no longer link to a page that isn't found; a partner's name still opens the partner's page (#750).

**Your business's logo** <!-- for: tester, host, partner -->
- Settings → Organizations: a logo you choose is now uploaded and saved at once, so your team and the people you invite see it. One chosen before needs choosing again (#751). Plan: back office, R (new).
- **Retest:**
  - [Senchi test plan: back office](test-plans/back-office.md): R (new)

**How many may join a plan** <!-- for: tester, host -->
- System → Groups and split payment sets how many people may join one shared plan (10 to 200, 200 by default). A full plan says so (#748). Plan: Groups, N5 (new, sys-admin).

**System → Gift cards and codes: affiliates**
- **Who they are** can't change once an affiliate has been paid. Before, linking one to another partner showed that partner everything paid before, and moved the tax withheld for GRA to it. For someone else, turn it off and add a new affiliate (#747, D320). Plan: gift cards and codes, G5 new (sys-admin).

**Affiliates, referrals and company credit: money on its way back** <!-- for: tester, host, partner -->
- An affiliate's share of a trip waits while any refund of it is on its way or still owed. The reward for sending a friend waits too. A company's credit left counts that money as owed again at once (#791, D342).

**Reports** <!-- for: host -->
- The monthly totals count companies' bank transfers, by the day they reached the account, and the ones paid back. Before, a trip paid by bank added nothing while its partners' share was taken off Kept. **Of it, by bank transfer** shows how much, and the CSV has it in its last column (#726, D319). Plan: reports and guest data, A7 new; A2 and A3 changed (sys-admin).

**Refunds Paystack doesn't answer** <!-- for: host -->
- When Paystack doesn't answer clearly about a refund, the page says it may have gone and that 82Brands is checking, and the site never sends it again by itself. Before, it was marked failed and could go twice (#752, D318).

**Refunds are marked paid back whatever Paystack's news of them carries**
- Paystack's news of a refund may have no id. The site now finds the refund by our own reference, or by the payment and amount, and card 5 says which. News that could be about either of two refunds is listed in card 8, not guessed (#777, D341). Plan: booking and payment, D7 (new, sys-admin).

**A refund owed is never lost to a restart** <!-- for: host -->
- When a partner says no, or doesn't answer in time, every refund the guest is owed is on record before the first is sent. If the server restarts in between, each is sent within about 15 minutes, or 82Brands is told, and money for a gift card goes back onto it by itself (#792, D343, D368).

**System → Payments: a refund with no clear answer**
- The site asks Paystack for it by our own reference, and closes it or sends it once more by itself (#778, D368). Only one that is still unclear stays pending, is listed in card 8 and emailed, to look for in Paystack first. Another refund of the same payment is refused until you mark that item resolved (#752, D318). The item closes by itself if Paystack turns out to have the refund. Plan: booking and payment, D8 (new, sys-admin).
- After a restart, card 8 also lists a refund Paystack refused, company transfers to pay back and any item nobody was emailed about, within about 15 minutes (#847, D368).

**Paying hosts for their own stays and experiences** <!-- for: tester, host -->
- Once 82Brands switches it on for you, what guests pay for your own stays and experiences joins your Payouts page every Monday, and 82Brands pays you. Set where you're paid at the top of the page, see what waits and why, and download your statement (#730, D328).
- Payouts says what 82Brands charges you: nothing, unless we have told you otherwise. If that changes, each stop and statement shows it (#731, D329).
- Reports has four new columns, last in the CSV: **Host owed**, **Host paid**, **Commission** and **Subscription**.

**System → Hosts' payouts**
- What 82Brands owes each host, whether it's paid from the list (off until you switch it on; only stops over from that day join), and paying it by hand or by Paystack transfer. Only a sys-admin can. Off with `NUXT_PAYOUTS_ENABLED`. Plan: payouts, H new; host sign-up, the approval box's words (#730, D328).
- What 82Brands charges a host: a commission on its own stops or a subscription a month, for every host or for one. Both are 0 until you set them. Plan: payouts, I new (#731, D329).
- A month of subscription charged by mistake can be written off, with a reason, until a payout that took it is sent (#806, D371). Plan: payouts, I8 to I11 (new).

**System → Organisations: an applicant asks to be removed**
- **Remove their details** deletes a business that applied and wasn't taken on, with its application, files and accounts. Two-step sign-in, and you type its web address. Plan: host sign-up, E new (#729, D330).

**Your own photos, days and closed dates** <!-- for: tester, host, partner -->
- Partners add photos from their phone to what they write: up to six, with words for each and a cover they choose. Your host sees them with the rest, and guests only once it's on sale. Where a photo was taken is removed ([Writing a new one](manual/34-your-experiences.md#writing-a-new-one)) (#744).
- Partners change their own days and start times, and close dates, under **Days and times**. Guests see it at once, the host is emailed, and anything already booked stays as booked ([Days and times](manual/34-your-experiences.md#days-and-times)) (#745).
- Hosts that would rather set the days themselves: Settings → Booking rules → **Partners' days and times**.

**Changing a price** <!-- for: tester, host -->
- A new rate, markup, or weekend or peak rate asks why and needs two-step sign-in. **Price history** on the product shows what it was, who changed it and why. A partner's new price asks the same when you take it on ([Products](manual/09-catalogue.md#products)) (#710).
- Saving a product's words or photos never moves its price. After Paystack's fee changes, tick **Work the guest price out again** on each product.

**A stay at Senchi** <!-- for: everyone -->
- The occasion called "A stay by the Volta" is now **A stay at Senchi**, at `/stay-at-senchi`. Its old address goes on to the new one, so links already shared keep working (#880).
- Romantic weekend, Honeymoon and Wellness reset no longer say the stay is by the lake or by the Volta: it's at Senchi, near it. Days out still say they're at the lake, because they are (#875).

**Sold out, before you try** <!-- for: everyone -->
- A departure that has sold out says so in the planner and on its own page, before anyone tries to book it. The planner puts the stop on one with room (#734, D332).
- An experience with set days and times no longer says its partner confirms them when you ask (#780).

**One car for two flights** <!-- for: tester, host, partner -->
- When flights on an airport pick-up land close together, the planner offers **Share the cars** and says who waits, and for how long. The price is for the cars they need together (#737, D333).
- Drivers: a flight that shares cars says so on its card. The first card has the cars and your pay.

**How was it?** <!-- for: tester, host -->
- After a trip, the booking page asks **How was it?**: stars for each stop, and a few words. A product's page shows its rating once enough bookings have rated it (5 by default), never with a name (#742, D334).
- Hosts: **Catalogue → Ratings** has guests' words to read before they show (D335).
- The privacy notice has a section on rating your trip, and says landing times are sent when flights share cars.
- Nobody is asked how it was after a funeral weekend, on the booking page or on WhatsApp (#885, D372).
- When WhatsApp is on, its How was it? has a button, **Rate my trip**, that opens the stars (#773, D372).
- **Retest:**
  - [Senchi test plan: WhatsApp](test-plans/whatsapp.md): B (B10 changed; B14 new); needs WhatsApp on
  - [Senchi test plan: guest booking](test-plans/guest-booking.md): L (L14 new)

**The planner on a phone** <!-- for: tester -->
- While you plan by talking, the newest message always shows whole, between the pass and the bar at the bottom, however tall the bar gets; on a short screen the pass makes room (#826).
- A shared plan's link opens straight on the plan it names, without showing the occasion's own day first (#808).
- The planner and the home page's **Make it a night?** no longer say a night or free time is "by the lake" (#782).

**System → Planner and Bookings** <!-- for: sys-admin -->
- **Flights that can share cars land within** (60 minutes) is in the airport pick-ups card. System → Bookings has **Ratings from guests**: how many before a page shows them (5), how long a guest can rate (30 days), and how many guests' words show (6).
- The API is 1.5.0: `fullTimes` and `soldOut` on quotes and availability.

**Tell me, and when and who** <!-- for: tester, sys-admin -->
- **Tell me** answers in a sheet that slides up over the page: your words, my reply and every way on in one list. Pull it down, Close or Escape and the page is as you left it. An occasion there opens its planner with your words (#827).
- On the **Stays door** and a stay's page, one line says when and who. Tapping it opens the same kind of sheet: this weekend, next weekend or midweek with prices, **Cheapest weekend** when they differ, **Pick dates** for a calendar with a price on every night, or say it in words. Who is adults, children and a cot (#827).
- In the planner's chat the ticket stands alone, and your day so far is in an outlined box under it (#827).
- What a guest would like, a cot included, now reaches the host: it's a note in the booking's history (#865).
- **System → Bookings** has the nights a weekend is, the nights a midweek escape is, and how many weekends Cheapest weekend compares.

**Stays door** <!-- for: tester -->
- The Stays door no longer says the stays are "by the lake" (#782, the two lines in it).

**Stays door and stay pages** <!-- for: tester, sys-admin -->
- Today can be booked: the first day people can book from is a setting in System → Bookings (today by default, up to 14 days ahead); the Stays door, a stay's page and the planner's When tiles follow it (#858, D350).

**Retest** <!-- for: tester -->
- [Senchi test plan: back office](test-plans/back-office.md): I (I12 new)
- [Senchi test plan: in-stay ordering](test-plans/in-stay.md): B, F, H (new), I (new)
- [Senchi test plan: WhatsApp](test-plans/whatsapp.md): H (new), I (new)
- [Senchi test plan: payouts](test-plans/payouts.md): H (H2, H5, H9), I (I1, I5) new; needs payouts on
- [Senchi test plan: host sign-up](test-plans/host-sign-up.md): E (new: E4, once 82Brands has removed the business; needs self sign-up on)
- [Senchi test plan: guides and creators](test-plans/guides-creators.md): F, G (new); D (D3 changed)
- [Senchi test plan: partner logins](test-plans/partner-logins.md): I (new)
- [Senchi test plan: the planner](test-plans/planner.md): AP, AQ (new); F (F10), AL (AL11), AN changed: a new price asks why; AS (new); O (O5, O7, O8, O10 changed), AG (AG1 to AG5, AG7 to AG11), AJ and W changed for the new sheet
- [Senchi test plan: the planner](test-plans/planner.md): AP, AQ (new); F (F10), AL (AL11), AN changed: a new price asks why; O (O9 changed; O17 to O19 new); AR (new); AK (AK6 changed; AK21 new); C (C13 changed)
- [Senchi test plan: guest booking](test-plans/guest-booking.md): L (new)
- [Senchi test plan: booking and payment](test-plans/booking-payment.md): T (T1 changed; T9 new)
