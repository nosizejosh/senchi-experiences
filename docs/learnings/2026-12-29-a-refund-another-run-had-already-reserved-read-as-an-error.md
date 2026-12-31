## 2026-12-29 — A refund another run had already reserved read as an error (#1255, #927)

| What happened | Why | Fix | Check |
|---|---|---|---|
| `split-check.mjs` saw one refund more than expected, once in four runs | `refundIfOwed()` looked for a refund, then reserved a whole one without looking again under the lock. When the minute's sweep reserved it in between, the notice failed with "Nothing left to refund" and went round again after the check had moved on, asking for what the check had meanwhile made Paystack refuse. No money moved twice | A whole refund is reserved as a part is: only if, under the booking's lock, there is still none | `split-check.mjs` drives the order with two database locks of its own, so it no longer depends on timing. "Look, then act" needs the second look under the lock that the act takes |
