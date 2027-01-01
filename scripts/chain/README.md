# The Site chat's chain tools

Used by `.claude/skills/merge-chain`. Run from the repository root.

| Script | What it does |
|---|---|
| `chainmig2.sh <prev> <branch>…` | Merges each branch into the next in the order given (through `chain2.sh`), regenerates a branch's own migrations on the merged meta so their numbers follow the merge order (D424), keeps the journal's `when` increasing (`whenfix.py`), commits. Stops with `REAL conflicts in <branch>` for what it can't resolve. `LOCAL="a b"` names branches whose local head to keep |
| `chain2.sh <prev> <branch>…` | The merge and the known resolvers: `keepboth.py` for append-only docs, `linewise.py` and `charmerge.py` for two chats' added lines in one file, `fixgroups.py`, `privver.sh` for the privacy notice's version |
| `renum.sh <file> <name>` | Regenerates one migration with drizzle-kit on the current meta; the original SQL is kept in `/tmp/orig_<name>.sql` to copy back |
| `datamig.sh <name>` | Registers a data-only migration (drizzle generates nothing for it) as the next number |
| `ckmark.sh` | Fails if a conflict marker is left anywhere |
| `fixticket.py` | The repeated smoke.yml `ds-ticket` line clash |
| `rowmerge.py`, `numunion.py`, `fmunion.py` | Union of table rows, of test-plan numbers, of feature-map rows when two chats added to the same list |

None of these touch GitHub; pushing, notes and labels are the skill's steps.
