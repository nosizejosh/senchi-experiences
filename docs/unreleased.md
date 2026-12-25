# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections testers should run again: one line per plan naming its file, `- [Senchi test plan: payouts](test-plans/payouts.md): A, F (new)`, and only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections (D159).
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

**Splitting a booking** <!-- for: tester, host -->
- Each person who pays a share gets their receipt, and a share paid twice goes back by itself. In 0.7.0 both stopped: the payment was recorded and nothing after it ran (#771).

**Weather changes with orders in the flat** <!-- for: tester, host -->
- A booking with an in-stay order that still owes money stays booked with its balance when a weather change applies. It was being marked paid (#772).
- In a group paying in shares, an in-stay order is no part of anyone's share when a weather change makes the day cheaper or dearer, so each gets back, or pays, the right amount (#776). Only where System → Weather lets such a group keep its day dry.
- A company's booking on credit, paid by bank transfer, stays paid when a weather change applies. It was going back to booked with everything left to pay (#772).
