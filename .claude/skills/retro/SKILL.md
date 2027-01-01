---
name: retro
description: End-of-batch retrospective (D87). List every correction Josh made in the chat and turn each into a check, or say why it can't be one. Use when a batch of issues is done or Josh asks for a retro.
---

# Retro at the end of a batch (D87, D89)

Adapted from Matt Pocock's `retro` skill (MIT, see `../THIRD_PARTY.md`). The point is fewer rules in CLAUDE.md and more checks that run every time.

1. **List Josh's corrections in this chat**, in his words, and any mistake a check caught late (CI red after "ready", a test plan failure he reported).
2. **For each, pick the cheapest check that would have caught it**, red first (D86):
   - a fixed pattern (a banned call, a file in the wrong place, a missing field): a unit test that scans the code, a lint rule, or a rule in `scripts/pr-guard.mjs`;
   - behaviour on the running server: a smoke step or a line in a check script;
   - a judgement call no check can make: a line for the fresh review's Standards brief (`.claude/skills/fresh-review/SKILL.md`), not CLAUDE.md.
   Look at what exists first (`package.json` scripts, the workflows, `scripts/`): an existing check that is unwired or can't fail is the finding.
3. **Also note** where the chat lost time: a file hard to find (add a pointer in `docs/README.md`), information it couldn't reach, an expensive step that could be cheaper.
4. **Do it or file it.** Small checks go in now, in their own pull request; bigger ones become issues labelled `chore`. Shrink each CLAUDE.md rule a new check enforces to one line naming the check, and give it a "Caught by" line in its own new file in `docs/learnings/` (D487).
5. **Report** in the chat: each correction → the check (with its pull request or issue), or why it can't be one.
