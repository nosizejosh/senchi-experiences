## 2026-12-31 — The planner's pass was under 4.5:1 on two occasions, and the gate passed (#1302)

| What happened | Why | Now |
|---|---|---|
| Small text on the pass read 4.39 on Romantic weekend and 4.44 on Honeymoon | `axe-check.mjs` named the planners it opened, and those two weren't among them. The pass is drawn in the occasion's colours, so one passing says nothing of the next | The gate makes its planner list from `seeds/themes.json`, as it does the occasion pages |
