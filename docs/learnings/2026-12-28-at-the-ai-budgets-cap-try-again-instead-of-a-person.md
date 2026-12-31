## 2026-12-28 — At the AI budget's cap, "try again" instead of a person (#1200)

| What happened | Why | Fix | Check |
|---|---|---|---|
| A guest on WhatsApp could be told "try asking again" when the month's budget had just run out | The switch is kept for 30 seconds; the gateway reads the budget fresh and refused the call, and WhatsApp treated the refusal as a failed answer | WhatsApp reads the budget fresh before it starts, as the planner does | `whatsapp-check.mjs` answers a guest, spends the budget at once and writes again. When a second place starts to check a limit, look at what the first one says when it is refused |
| A gate could be taken out with every check green: a desk switched on before its tests passed | The checks ran with a stand-in model, which the gate lets through | `desk-state.test.ts` holds the gate and the two places that ask it | A check that runs in a way the rule exempts can't see the rule go |
