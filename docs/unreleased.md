# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections testers should run again: one line per plan with its link, naming only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections.
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

**Back office** <!-- for: host -->
- Customers is now **Guests** everywhere: the menu, the page title, the shortcut (**g** then **g**) and the address (`/guests`). An old link to `/customers` still takes you there (#421).

**Booking and paying** <!-- for: everyone -->
- **Remind me on this phone** on the booking page: a notification two days before the trip and before a balance is due, asked for only when tapped. Android and laptops; iPhone once the app is on the Home Screen (#246, D149).
- Joining an occasion's list or saving something with no signal is kept on the phone and sent when the signal returns (#246, D150).

**Platform**
- Reminders on guests' phones need `NUXT_PUBLIC_PUSH_KEY`, `NUXT_PUSH_PRIVATE_KEY` and `NUXT_PUSH_SUBJECT` in Railway (make the pair once: `npx web-push generate-vapid-keys`); staging pushes only to bookings whose email or phone is on the allowlist (#246, D149).

**Retest**
- [Senchi test plan: reminders and offline](https://claude.ai/artifact/Vr2XymZFNgThqH4XyzPnAt): A, B, C, D (new)
