# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections testers should run again: one line per plan naming its file, `- [Senchi test plan: payouts](test-plans/payouts.md): A, F (new)`, and only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections (D159).
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

**Your profile** <!-- for: tester, host, partner -->
- When Google sign-in is on, **Link Google** brings you back to your profile, which says you're linked, or which Google account to choose when the address was a different one (#697).

**Reports** <!-- for: tester, host -->
- Under the monthly totals, how often booked guests tapped **Plan it with your group**, by month and occasion. Only the number is kept, never whose booking it was (#320, D293). Plan: reports and guest data, E new (sys-admin only).

**System → Themes**
- Each occasion has its own **Plans start on** (Edit → Status): the weekday the planner opens on when the guest hasn't chosen. Every occasion keeps the day it had; System → Planner's last card is now **Ideas**, with the deck's size only (#679, D294). Plans: theme editing, I new; planner, AM (sys-admin only).

**Booking rules: your own group size and Today** <!-- for: tester, host -->
- **Settings → Booking rules** has **Group size and Today**: the largest group that books straight away (10), when a quote request turns red (24 hours) and how long before they fall due balances show (7 days). They're the platform's until your owner sets your own (#674, D295).
- Home's list is now **Balances coming due**.

**Booking for a big group** <!-- for: tester, host, partner -->
- For a group the host prices first, the planner says **Ask to book** and the Book screen says why and what the day usually comes to. It said "Hold my places and pay" before, though nothing was held (#702).

**System → Bookings: group size and Today**
- The three numbers moved to a card of their own, with the values and history they had. The review of any rule now says what a change reaches (some said "current.applies", #703). The API answers a quote with its host's own group size (1.4.0). Plans: back office, O new (O1 is backoffice); booking and payment T1, T6, T8.

**Your photo** <!-- for: tester, host, partner -->
- **Settings → Profile** has **Photo**: add, change or remove your own. It's cropped to a square and seen by your team and 82Brands, never by guests (#501, D296).

**A moment for each occasion** <!-- for: everyone -->
- Tap the Lake day-out's postcard and the water answers. When a booking is confirmed, its occasion plays a small moment of its own: caps for a graduation, balloons for a birthday, two rings for a honeymoon. The funeral weekend stays quiet, and Less motion turns them off (#360, D297). Plan: motion and media, G new.
- With **Less motion** on, the trip page no longer goes blank the first time a booking shows as confirmed (#727).

**The flight home, and flights for a group** <!-- for: tester, host, partner -->
- Flying home after the trip? The planner offers **Add the drop-off**: give your flight and I say when the car leaves, and the day ends at the airport (#644, D298).
- On a shared plan, each person adds their own **Flights**. Only they and the organisers see them, and the organiser's pick-up and drop-off start with everyone's.
- Drivers: a transfer can be **Drops off at the airport for the flight home** (Catalogue), and your card shows when your car leaves and for which flight. Plans: near you, F new (F6 is backoffice); groups, O new.
