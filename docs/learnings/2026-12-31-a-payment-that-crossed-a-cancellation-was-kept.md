## 2026-12-31 — A payment that crossed a cancellation was kept (#1354)

| What happened | Why | Now |
|---|---|---|
| Someone paid seconds before their booking was cancelled, Paystack's notice came after, and nothing went back | `refundIfOwed()` takes a cancellation to have counted every payment with an earlier `paid_at`. This one wasn't in yet, so it wasn't counted | `settleCharge()` puts its refund down as it applies the payment. `hunt-ticket-check.mjs` pays, cancels, then sends the notice twice |
