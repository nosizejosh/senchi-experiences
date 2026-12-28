## 2026-12-28 — D449: A playbook is data, one breach is one run, and what can't be undone is only ever level 3

- **Decision (#1089, epic #1085):** when a rule's measure crosses its limit, its **playbook** runs. A playbook is a row in `layers/rules/server/playbooks/registry.ts`: the rule, what counts as crossed, an action, and which of the rule's levels it runs at. The runner has no branch for any of them. Limits and levels stay the rulebook's own (D430), so there is one number in one place.
  - **Level 1** writes a task with what acting would do; the owner does it, or declines with a reason. **Level 2** acts, tells the owner and can be undone. **Level 3** is written and waits for an approval (#1090). Level 0 starts nothing.
  - **Actions come from a fixed list** (`actions.ts`), three to start: pause a partner's instant booking (D450), take a company's credit terms off, put up a banner. Each looks at what it is about on the server, once when the task is written and again as it acts.
  - **One breach is one run.** The run's row is the breach: a unique index allows one open row for a playbook and what it is about. It ends when the number is back inside its limit, and only then can the next one start. An undo doesn't end it, so the app doesn't do again what a person just undid.
  - **What can't be worked out decides nothing:** it neither starts a run nor ends one. A subject gone from the measure (a company that owes nothing) is back inside.
  - **Money, a message to someone new, a delete and publishing are only ever level 3** (D88), whatever the rule is set to: the action names its door, the level follows from it, and `mustBeApproved()` refuses it without an approval. `one-way-doors.test.ts` reads each action's code and fails one that opens a door it doesn't name. None of the first three does.
  - **Every playbook has a switch, all off,** and all start at level 1 (Josh, 28 Dec 2026). The switches are a settings group (`rules.playbooks`): two-step sign-in, a reason, a history. Doing a task and undoing one need two-step sign-in too, since an undo can give a company its credit back (D254).
  - **Level 2's twenty** (D430) counts tasks done as they were written. If what a task would do has changed since, nothing is done and it is written again.
- **The first six:** R5 (one partner's refunds) and R18 (its yeses) pause that partner; R6 takes a company's credit off; R2, R3 and R31 put up a banner. R16's scout task, and R26 and R27's chasers, wait for the parts of the app they need (#1106, #1112).
- **R5's overall share has no playbook:** no one partner is to blame for it. The control room shows it (#1088).
- **R2 and R3 wait for the costs and the cash** (#1091): until they are entered there is no number, so neither can start.
- **Looked at every hour**, at 52 minutes past, whatever a rule's own "checked" says: a look costs nothing and starts nothing twice.
- **Who is told:** the attention addresses and phones (D339), and the rule's owner when that is somebody else, in one message for all a look started. Phones get rule numbers alone.
- **Why:** a limit nobody acts on is decoration, and a response that lives in code can't be read, switched off or judged.
- **Replaces:** nothing. Builds on D430, D431, D88 and D267.
- **Migration 0148** adds `rule_run` (row-level security on, no policy) and `partnership.instant_paused_at`.
