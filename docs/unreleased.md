# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections testers should run again: one line per plan naming its file, `- [Senchi test plan: payouts](test-plans/payouts.md): A, F (new)`, and only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections (D159).
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

**Weekday, weekend and peak prices for stays** <!-- for: tester, host, partner -->
- A stay can cost more on weekend nights and on peak dates. Set the rates, the nights and the dates in Catalogue → the stay → Weekend and peak nights; guests see "from" and what each night costs, and their price adds up night by night ([Catalogue](manual/09-catalogue.md)).
- F2 and F3 (test listings) now cost GH₵704 a night, GH₵880 on Friday and Saturday nights and GH₵1,115 on peak dates.
- Partners are paid each night at the rate it had when the guest booked.

**Retest**
- [Senchi test plan: the planner](test-plans/planner.md): AN (new), R, W
- [Senchi test plan: AI agents](test-plans/ai-agents.md): A, B
