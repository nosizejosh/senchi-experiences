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

**System → Gift cards and codes: affiliates**
- **Who they are** can't change once an affiliate has been paid. Before, linking one to another partner showed that partner everything paid before, and moved the tax withheld for GRA to it. For someone else, turn it off and add a new affiliate (#747, D320). Plan: gift cards and codes, G5 new (sys-admin).

**Reports** <!-- for: host -->
- The monthly totals count companies' bank transfers, by the day they reached the account, and the ones paid back. Before, a trip paid by bank added nothing while its partners' share was taken off Kept. **Of it, by bank transfer** shows how much, and the CSV has it in its last column (#726, D319). Plan: reports and guest data, A7 new; A2 and A3 changed (sys-admin).

**Refunds Paystack doesn't answer** <!-- for: host -->
- When Paystack doesn't answer clearly about a refund, the page says it may have gone and that 82Brands is checking, and the site never sends it again by itself. Before, it was marked failed and could go twice (#752, D318).

**System → Payments: a refund with no clear answer**
- It stays pending and is listed in card 8 and emailed, to look for in Paystack first. Another refund of the same payment is refused until you mark that item resolved (#752, D318). Nothing to retest: Paystack's test mode can't be made to do it.
