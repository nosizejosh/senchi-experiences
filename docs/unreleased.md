# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections testers should run again: one line per plan naming its file, `- [Senchi test plan: payouts](test-plans/payouts.md): A, F (new)`, and only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections (D159).
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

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

**System → Planner and Bookings** <!-- for: sys-admin -->
- **Flights that can share cars land within** (60 minutes) is in the airport pick-ups card. System → Bookings has **Ratings from guests**: how many before a page shows them (5), how long a guest can rate (30 days), and how many guests' words show (6).
- The API is 1.5.0: `fullTimes` and `soldOut` on quotes and availability.

**Retest** <!-- for: tester -->
- [Senchi test plan: the planner](test-plans/planner.md): AP, AQ (new)
- [Senchi test plan: guest booking](test-plans/guest-booking.md): L (new)
