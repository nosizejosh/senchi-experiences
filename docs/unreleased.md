# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections testers should run again: one line per plan naming its file, `- [Senchi test plan: payouts](test-plans/payouts.md): A, F (new)`, and only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections (D159).
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

**Paying hosts for their own stays and experiences** <!-- for: tester, host -->
- Once 82Brands switches it on for you, what guests pay for your own stays and experiences joins your Payouts page every Monday, and 82Brands pays you. Set where you're paid at the top of the page, see what waits and why, and download your statement (#730, D328).
- Payouts says what 82Brands charges you: nothing, unless we have told you otherwise. If that changes, each stop and statement shows it (#731, D329).
- Reports has four new columns, last in the CSV: **Host owed**, **Host paid**, **Commission** and **Subscription**.

**System → Hosts' payouts**
- What 82Brands owes each host, whether it's paid from the list (off until you switch it on; only stops over from that day join), and paying it by hand or by Paystack transfer. Only a sys-admin can. Off with `NUXT_PAYOUTS_ENABLED`. Plan: payouts, H new; host sign-up, the approval box's words (#730, D328).
- What 82Brands charges a host: a commission on its own stops or a subscription a month, for every host or for one. Both are 0 until you set them. Plan: payouts, I new (#731, D329).

**Retest** <!-- for: tester -->
- [Senchi test plan: payouts](test-plans/payouts.md): H (H2, H5, H9), I (I1, I5) new; needs payouts on
