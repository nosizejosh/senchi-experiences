# What's new, not released yet

What's on the test site (`develop`) but not in a release. One file per pull request, so two never edit the same lines (D379, as decisions since D214). The app folds them into **On the test site now** at the top of What's new (D93). Nothing here is published anywhere else, so adding a file needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

A pull request that changes something a person can do adds `<issue>-<short-title>.md` (lower case, hyphens), for example `711-change-your-sign-in-email.md`:

```markdown
**Your profile** <!-- for: tester, host, partner -->
- Change the email you sign in with, from Settings (#711).

**Retest** <!-- for: tester -->
- [Senchi test plan: back office](test-plans/back-office.md): R (R4 new)
```

- Start with a group: a bold label on its own line, no headings. Say who reads it in a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- Use a label another entry already has when it is the same subject for the same readers: the two show as one group.
- **Retest** lists the test-plan sections testers should run again, one line per plan, and only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections (D159). Write the link as above, `test-plans/<area>.md`: it is read from `docs/`, where the release puts it. Every entry's list becomes one, last.
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

See them all as the app does: `node scripts/fold-unreleased.mjs`. The release branch gives it a heading and it moves them into `releases.md` (`docs/code/18-git-flow.md`, Releasing).
