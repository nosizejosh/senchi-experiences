# Decisions from D214

One file per decision, named `D<n>-<short-title>.md` (lower case, hyphens). The first line is the usual heading, `## <date> — D<n>: <title>`, then Decision, Why, Replaces as in `docs/decisions.md`. Two pull requests then never edit the same lines, so merging them never conflicts. The docs guard checks the name, the heading, and that a number is used once across this folder and `docs/decisions.md`. D1 to D213 stay in `docs/decisions.md`; a new decision is never added there (D214, #459).

To find one: `ls docs/decisions`. To read them in order: `cat docs/decisions/D*.md`.
