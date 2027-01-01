## 2026-12-31 — A starter places check failed now and then (#1345)

| What happened | Why | Now |
|---|---|---|
| `starter-check.mjs`, "an empty list deletes nothing, of any list", expected Pharmacy and was sometimes told another list | Two lists were short at that step, and the import named whichever a `GROUP BY` with no order gave first (#1310 again) | `shortList()` names the one missing the most, then by name, and the unit test tries both orders. To make such a check fail on demand, `ALTER DATABASE <name> SET enable_hashagg = off` turns the groups another way round |
