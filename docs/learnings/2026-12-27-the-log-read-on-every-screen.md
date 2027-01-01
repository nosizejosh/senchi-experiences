## 2026-12-27 — The log read on every screen (#1036, #1161)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| **Checkout opened** had no payment, so a payment's story began at Payment received and a checkout nobody paid couldn't be found (#1161) | The event is written while the payment is still inside its transaction. `trace()` looks a reference up on another connection, didn't see it, and left it out as unknown | A reference that is the event's own booking code and a number is ours, and is kept without looking | `activity-check.mjs`, "a payment, and what its own run did". Whatever looks up a row that the caller has just written uses the caller's transaction, or doesn't need the row |
