## 2026-12-31 — A sales draft with nothing left to do waited until it ran out (#1276)

| What happened | Why | Now |
|---|---|---|
| A draft to a lead since lost stayed in Approvals, and the team was emailed that it ran out | Only a rule's run had a way to take its approval back. `approvals-check.mjs` always tapped Approve before asking what had happened | The inbox's job looks again at whatever waits with no run; the check closes one with nobody tapping |

The first fix closed a refund request while an earlier refund of the same payment was only pending, and Paystack can still refuse that one. The refund's `look()` now says it can't be done for the moment; only money that can't come back says nothing is left.
