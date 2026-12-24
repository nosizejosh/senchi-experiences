# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections testers should run again: one line per plan naming its file, `- [Senchi test plan: payouts](test-plans/payouts.md): A, F (new)`, and only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections (D159).
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

**In the flats** <!-- for: tester, host -->

- **Order from a QR card.** Guests staying in a flat scan its card and order breakfast, dinner, a celebration or a car, and pay there and then. They see each step until it's done, and get their money back for anything you can't do. Turn on a flat's card and choose the menu in **In-stay ordering** (#66).
- **The host app.** Today on your phone at `/host/<your organisation>`: new orders, arrivals and departures. It opens with no signal, keeps your taps and sends them when the signal returns (#66).
- **Orders from the flats** on Home: what guests ordered, red when nobody has seen it, and money to send back.

**Retest** <!-- for: tester -->

- [Senchi test plan: in-stay ordering](test-plans/in-stay.md): A, B, C, D, E, F, G (new)
