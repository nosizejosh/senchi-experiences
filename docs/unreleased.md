# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections testers should run again: one line per plan naming its file, `- [Senchi test plan: payouts](test-plans/payouts.md): A, F (new)`, and only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections (D159).
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

**Inbox** <!-- for: tester, host -->
- The sample mail is gone. Inbox will show guests' WhatsApp chats that need a person, once WhatsApp is switched on. Until then messages go by text and email as before. ([34 WhatsApp](manual/34-whatsapp.md))

**Platform**
- WhatsApp is built and switched off: booking messages, reminders, partners' Yes and No, and guests' chats (#43, #507, #61). System → Reminders shows its state, the templates and when messages go.

**Retest**
- [Senchi test plan: WhatsApp](test-plans/whatsapp.md): A (new)
