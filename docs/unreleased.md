# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections testers should run again: one line per plan naming its file, `- [Senchi test plan: payouts](test-plans/payouts.md): A, F (new)`, and only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections (D159).
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

**Paying together** <!-- for: everyone -->
- On a split bill, everyone in the group sees who has paid; amounts are the organisers' (and your own) unless an organiser shows them to everyone. Each person paying gets a text (Ghana numbers, until WhatsApp) when the bill is split and 3 hours before the deadline, and organisers can remind someone, or everyone who hasn't paid, once every 6 hours (#102).
- Team budgets: a company paying for a team trip sets an allowance per person (or a budget for the team); everyone sees how far their choices go over it, the company pays up to it in one payment with one receipt, and each person pays anything over it themselves (#103).
- A day the host prices (a team day-out, a large group) can be split once the quote comes, with everyone paying by the quote's last day at the latest (#534).

**Quotes** <!-- for: host -->
- A quote a group has split between its members can't be priced again, have its stops changed or move to another day: cancel it and ask the group to book again (#534).

**Retest**
- [Senchi test plan: groups](test-plans/groups.md): K (new), L (new), M (new)
