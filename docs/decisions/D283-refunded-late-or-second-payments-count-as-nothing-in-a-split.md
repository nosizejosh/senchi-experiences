## 2026-12-24 — D283: A late or second payment refunded in full counts as nothing in a split booking too

- **Decision (#690):** D279's rule, and D268's for a payment held for a person to refund, now hold wherever a split booking's money is added up. One function says which payments count, `ownedPayments()`: not one held, nor one refunded in full (sent, or on its way) as `late_payment` or `overpaid`. `nextCharge()` uses it, and so do `splitDue()` (checkout, Pay on the booking page, the reminders, and whether the booking may confirm), `splitProgress()` (what the group page shows), `paidTowardShares()`, `coverShare()` and `dropShare()`, which now all take the booking's refunds. A second payment's own refund (`refundIfOwed()`) also leaves a held payment out, so it can't give back money that is already owed back separately.
  - As D279: a refund that failed, one in part, and one for any other reason leave the payment counted.
  - The group page's **paid** takes off only refunds of payments that count, so a payment sent back isn't taken off twice.
- **Why:** split checkout added up every successful payment. A payer whose late change payment of GH₵200 went back would, after a dearer change raising their share by GH₵200, be asked for nothing. No guest meets it today, because weather changes on split bookings are off until #642; this is in place before it.
- A fixed guarantee that keeps money right, so it stays code (D193), not a setting (D267).
- **Replaces:** D279's "Left for later". No schema change.
