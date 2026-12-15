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

**The guest site** <!-- for: tester, host -->
- `/llms-full.txt`, the file AI assistants read, carries each experience's and stay's **Questions** with the same answers as its page (#391).

**Retest**
- [Senchi test plan: search and structured data](https://claude.ai/artifact/Gx4RLr5NVoXK6YTAT1dsR7): C (new)
