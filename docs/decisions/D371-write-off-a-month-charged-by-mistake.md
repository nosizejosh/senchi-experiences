## 2026-12-26 — D371: 82Brands can write off a month of subscription charged by mistake

- **Decision (#806):** in System → Hosts' payouts, each month of a host's subscription still to come off has **Write off**. A sys-admin gives a reason and ticks that it was charged by mistake. The month is never charged again.
- **What it covers:** all that is left of the month, so what no payout being sent, or paid, has taken. The payout still to pay gives it back at once and takes the next month owed, if any. One Paystack refused gives it back too, and takes no other: nothing had gone.
- **Hard blocks, in code:**
  - Only a sys-admin with two-step sign-in, with a reason, a tick and the amount they saw (409 if it moved).
  - Never a month taken by a payout that is being sent or is paid: its amount and its statement stand. Pay the host back by hand if it was wrong.
  - Once, under the payout list's lock, so it can't cross a payout being paid: one of the two goes through, and the other says the amount changed. The database refuses more written off than was charged.
  - Audited with the reason, in the same transaction. It can't be undone: a month is charged once (D329), so take back a write-off made by mistake by agreeing it with the host.
- **No money moves:** the host is paid more on its next payout, by the same steps as before.
- **Shown:** the host sees its months still to come off and those written off on its Payouts page, without the reason. Reports' **Subscription** and Home's **Our margin** count the month less what was written off, in the month it was for, so a past month's figures go down: Finance copies that month again.
- **Not a setting (D267):** the rules above keep money safe, so they are code (D193).
- **Why:** D329 left no way back from a wrong amount or a host switched on too early, except changing the database by hand.
- **Replaces:** nothing. It closes the "not here" line in D329.
- **Data:** `host_charge.written_off_pesewas`, `written_off_at`, `written_off_by`, `write_off_reason` (migration 0117). `amount_pesewas` stays what was charged.
