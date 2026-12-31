## 2026-12-31 — The built server didn't start, with every unit test green (#1108)

| What happened | Why | Now |
|---|---|---|
| "Cannot access 'reportUnanswered' before initialization" as the production build started. Tests, types and lint had all passed | `dutyCalls.ts` lists by kind who to ask whether a call is still needed, as the file loads. That file and the field layer's need each other, and in the one built file a `const` isn't there yet | What one layer lists from another at load time is a function declaration, which is there from the start. Only the built server shows it: start it before calling server work done |
