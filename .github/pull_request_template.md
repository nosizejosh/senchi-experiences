## Summary

<!-- One sentence: what does this change do? -->

## Type

- [ ] Feature
- [ ] Bug fix
- [ ] Refactor / tech debt
- [ ] Docs / config only

## Decisions

- [ ] Decision logged as a file in `docs/decisions/` (D214)? (Required when this changes schema, seeds, pricing, policies or payments, or differs from the PRD or TRD.)
- Which PRD or TRD section does this change? <!-- e.g. PRD › Data model; TRD › Payments; none -->

## Test plan sections

<!-- For Test Lab rounds (D64). Add or change the tests in docs/test-plans/<area>.md in this pull request (D159), then name the file and list its sections this PR adds or changes, or "none". -->
- Plan: <!-- e.g. docs/test-plans/planner.md -->
- New sections: <!-- e.g. AH, AI -->
- Changed sections: <!-- e.g. C (C4, C7), F -->
- What's new: <!-- your file in docs/unreleased/ (its README says how, D379), with its Retest line naming the file and the sections testers can run (D93); or "no person-facing change" -->

## One-way door

<!-- D88, docs/code/35-one-way-doors.md. "none", or which door this opens (money moving, messages to real people, destructive database changes, deleting guest or tenant data, publishing, auth/permissions/RLS, secrets and env) and where its proof is. The docs guard labels door pull requests `one-way-door`; Josh reviews them. -->

## Proof

<!-- Required before you mark the pull request ready (D86); the docs guard fails a ready pull request without it. Paste the result lines; don't describe them. "Tests pass" alone is not proof. A pull request that changes only docs/ and Markdown needs none. -->
- Commands run, with their result lines: <!-- first what `node scripts/ready.mjs <this pull request's number>` prints, as it prints it: the merge gate reads those lines (D522). Then the rest, e.g. `node scripts/booking-check.mjs`: 31 ok, 0 FAIL -->
- Red first: <!-- a fix that adds a check: revert the fix, run the check, paste its failing line, restore. Or "no new check" -->
- Screenshots: <!-- UI: phone and laptop (attach here, or "sent in chat"). Or "no UI change" -->
- Test plan on the production build: <!-- the plan and sections you ran, with the pass count. Or "none" -->
- Fresh review: <!-- feature or one-way-door: what the fresh review found and what you did (D89, .claude/skills/fresh-review). Or "chore" -->
