---
name: diagnosing-bugs
description: Diagnose a hard bug or a slow page from a failing repro, not from reading code or logs. Use when something is broken, throwing, failing on staging, or slow.
---

# Diagnosing a bug (D89)

Adapted from Matt Pocock's `diagnosing-bugs` skill (MIT, see `../THIRD_PARTY.md`). It agrees with CLAUDE.md rule 7: reproduce on the production build before changing code.

1. **Open a `bug` issue first** (CLAUDE.md rule 9) with the symptom in Josh's words.
2. **Build a loop that goes red on this bug.** One command, already run, that drives the real code path and checks the exact symptom: a unit test, a curl against the production build (the verify skill sets one up), a step from `smoke.yml`, a check script, or a Playwright snippet like `flow-check.mjs`. It must be repeatable and take seconds. A flaky bug: loop the trigger until it fails often enough to work with. No red loop, no theories: if you can't build one, say what you tried and ask Josh for a capture (a log with no guest details, a screen recording, the exact steps).
3. **Shrink it** to the smallest scenario that still fails.
4. **Write 3 to 5 ranked, falsifiable hypotheses** ("if X is the cause, changing Y makes it go away"). Show them to Josh if he's there; don't wait if he isn't.
5. **Probe one variable at a time.** Tag temporary logs `[DEBUG-<4 chars>]` so one grep removes them all. Never log guest phones or emails. For slowness, measure first (Lighthouse, timings), then bisect.
6. **Fix with a regression check at the right seam:** where the bug actually happens. A unit test that can't reach the real chain gives false confidence; then the check goes in the smoke test or a check script (CLAUDE.md rule 5). Show it red without the fix, then green (D86).
7. **Clean up:** the loop is green, no `[DEBUG-` left, and the cause is stated in the commit and, if it cost more than an hour or got past the smoke test, in a new file in `docs/learnings/` (D487).
