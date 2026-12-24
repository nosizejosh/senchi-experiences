## 2026-12-24 — D283: Money sent back as late or extra never counts toward a split booking's shares

- **Decision (#690):** wherever a split booking's money is added up, each payment counts for what is left of it after refunds of money that never belonged to the booking (`late_payment` or `overpaid`, sent or on its way), and one held for a person to refund (D268) counts as nothing. One function says so, `ownedAmounts()`, and everything goes through it: what each payer is asked (`splitDue()`: checkout, Pay, the reminders) and whether the booking may confirm; the group page (`splitProgress()`); covering and dropping out; and a team budget's receipt.
  - **A part sent back is taken off too.** On a split booking the site itself refunds part of a payment as `overpaid`, when a payer's share rose between two open checkouts (D178). An unsplit booking's `nextCharge()` keeps D279's rule (only a refund in full takes a payment out): nothing refunds it in part for these reasons.
  - **Paid in full means every share is in**, each payer counted up to their share (`splitPaidInFull()`), also when the last partner says yes. That step used to add up everything received.
  - A refund that failed, or for any other reason (`admin`, `cancelled`, `partner_declined`), still leaves the payment counted, as D279.
- **Why, and what guests could meet before this:** the issue came from weather changes, which split bookings can't have until #642. The fresh review found the same sum wrong today, without one:
  - someone pays their share twice, one payment goes back, then they cover a friend's share: they were asked for too little, and the booking could confirm short;
  - on a deposit split with a stop the partner confirms, a duplicate could make the booking read `paid` when the partner said yes, and the balance another payer still owed could then no longer be collected.
- A fixed guarantee that keeps money right, so it stays code (D193), not a setting (D267).
- **Replaces:** D279's "Left for later". No schema change; bookings already confirmed aren't looked at again.
