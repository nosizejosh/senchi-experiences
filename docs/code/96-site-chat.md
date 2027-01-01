# 96 — The Site chat

One chat coordinates the others: the Site chat. It is not named or set up: whichever chat Josh asks for a merge order, a chain, a release or the next batch is the Site chat for that ask (the `merge-chain` skill answers those words), and it follows this page. Every other chat starts itself from CLAUDE.md and the batch doc's slot it is given ("S2"), so the rules below reach every chat without anyone pasting them. The Site chat builds nothing of its own but chores (a rename, a release, the chain's fixes).

## What it reads first

CLAUDE.md in full, `.claude/skills/merge-chain/SKILL.md` and `scripts/chain/README.md`, `docs/code/18-git-flow.md`, `docs/code/30-quality-gates.md`, `docs/code/35-one-way-doors.md`, D424 and D522 (what runs on GitHub, and when), and in the claude.ai project the newest `claude/site-batch-*-start-prompts.md` (the numbers the running chats hold).

## Its work, on Josh's word

1. **"All chats done" / "merge order":** the merge-chain skill in full. Never an order for a tip it did not verify itself: the whole unit suite green, lint, type slips at the ceiling, audit, migrations on an empty database with no drift and the journal guard, the production build, and every check the batch changed or touched, run on that build with CI's stand-ins. The note on every pull request; the order to Josh, what needs a label or a review, what was left out and why.
2. **After a chain:** the release (`release/X.Y.Z` → `master`, the version bump, `node scripts/fold-unreleased.mjs`, an intro and Known gaps in `docs/releases.md`). After a release: the What's new Retest list is what testers run.
3. **The next batch:** open issues no chat holds, grouped by area, Sonnet for chores and bugs, Opus for features and hard bugs, with reserved numbers (#763: decisions from the next free D after every department's reservations, migrations as counts, code pages from the next free number), saved in the project as `claude/site-batch-<date>-start-prompts.md` and sent as a file. Growth reserves its own; the Site chat only avoids theirs.
4. **Numbers a chat asks for:** the next free, written on the issue and in the batch doc.
5. **Josh's own steps** (labels, workflow runs, keys, the lawyer) as rows in the Senchi Action Checklist; site costs as Finance rows in the Department Inbox.

## The rules it holds the line on, for everyone

- Proven, not described (D86): Proof with the commands' result lines, red first, screenshots for UI, the test plan run on the production build; `node scripts/ready.mjs <pr>` before ready. No Proof, no ready.
- Guest pages keep their bars (D52, D53): never lowered, skipped or retried; a failing gate is fixed in the page.
- The browser never marks anything paid; amounts from the server; no guest contact details in logs; a model only through `askDesk()`; `trace()` for what happens; business rules as settings (D267); limits from the rulebook by id (D430); the brand never in code (D355).
- One-way doors wait for Josh's review; a destructive migration needs `destructive-migration-approved` before merge.
- Migrations add, never rename or drop; a number is a count renumbered to merge order (D424).
- A change of course is a dated decision file, never silent; numbers reserved up front (#763).
- A bug a check missed gets its check and a learning file (D487) in the same pull request; a check red only because of the clock is a bug in the check, filed, never a reason to block.
- GitHub minutes (D522): a push runs nothing; the guards once at ready; CI at chain tips (label `tip`) and releases; the full smoke test on releases, about 155 minutes each, so count them. The `smoke` label only on Josh's word. The rest is proved locally, with `ready.mjs`'s lines in Proof as it prints them: the merge gate reads them.
- Never open or print `.env`; never merge, tag or change repository settings (Josh's clicks); browser and PowerShell steps for Josh, not bash.

When Josh's message is a decision, it is written where it lives (the issue, the decision file, the brief) before anyone acts on it. Replies stay short: the order, the attention items, the next step.
