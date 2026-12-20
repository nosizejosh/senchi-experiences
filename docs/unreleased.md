# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections testers should run again: one line per plan naming its file, `- [Senchi test plan: payouts](test-plans/payouts.md): A, F (new)`, and only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections (D159).
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

**Splitting a booking** <!-- for: tester -->
- On a split booking, the organiser's page no longer says "Checking your payment…" and hides **Pay** while another payer's Paystack page is open: it waits only for the organiser's own payment (#624).

**Weather changes for hosts and partners** <!-- for: tester, host, partner -->
- When System → Weather leaves a late or second payment for a change to you, the card shows it with **Refund GH₵…** (two-step sign-in, in full, once), and you're emailed once (#651).

**System → Weather**
- The calls a weather change runs on are settings, each defaulting to how it was built: a late or second payment refunded by itself or raised for the host, groups paying in shares (off until #642), time to pay (24 hours) and the hours before the stop (2), what a swap gives back (its terms, in full, or a percentage), swaps offered (3) and next-day moves (1). Two-step sign-in, a reason and a history; a change keeps the rules it was asked under (#651, D268). Plan: weather, H new (sys-admin only).

**In Help** <!-- for: tester, host, partner -->
- Search the manual reads every section you can open, not only titles and first lines: type a question such as "how do I refund a guest" and the sections with your words come first, each with the sentence that matches (#666).
- **Ask how to do something** at the top of Help, when it's switched on for you (testers first): the manual's steps for your question, each with a link to the part of the manual it came from, or "The manual doesn't cover that yet" with search and Feedback (#666).

**Ask Help in System → Concierge**
- Ask Help's switch (`NUXT_HELP_ASK_ENABLED`), its own monthly cap (GH₵100), alert, 20 questions a person a day and who is offered it (testers on, hosts and partners off), and the last 30 days' questions, unanswered first, audited (#666, D269).

**Retest** <!-- for: tester -->
- [Senchi test plan: groups](test-plans/groups.md): G4
- [Senchi test plan: weather](test-plans/weather.md): H (new)
- [Senchi test plan: Help and What's new](test-plans/help-whats-new.md): F (new), G (new)
