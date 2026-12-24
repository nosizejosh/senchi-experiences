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
