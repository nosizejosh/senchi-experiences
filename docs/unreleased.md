# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections testers should run again: one line per plan naming its file, `- [Senchi test plan: payouts](test-plans/payouts.md): A, F (new)`, and only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections (D159).
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

**Memories** <!-- for: tester, host -->
- **Memories, the group's album:** from the trip's first day, members of a shared plan open **Memories** from the group page: everyone on the trip adds photos and clips from their phone or its camera, sees the best of the day and everything newest first, hearts, saves, marks **Not in our story** and removes their own (organisers any). Only the people on the trip see it, never Senchi, the host or partners; it is deleted 13 months after the trip, and **Save all** downloads the lot until then. With no signal, the phone keeps what was added and sends it later (#133, D208 to D211, D240, D243).
- **Privacy notice:** Memories is now open, for the people who joined by the trip's last day; each phone's key is also kept as a cookie only the album reads; hidden details are removed from photos and clips when they arrive; hearts and marks are kept; leaving the plan closes the album (privacy-2026-12-19-76a9c8fc).

**Retest**
- [Senchi test plan: memories](test-plans/memories.md): A (new), B (new), C (new), D (new), G
