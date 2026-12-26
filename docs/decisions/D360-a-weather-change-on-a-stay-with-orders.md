## 2026-12-26 — D360: A weather change on a stay with in-stay orders, or a company's bank transfer

- **Decision (#846):**
  - **A paid booking stays paid when a change applies.** What a dearer change adds is paid before it applies, and a cheaper one only takes off. So anything short was given back as a goodwill, and checkout never asks for that again. The booking page and the back office say nothing is left on a paid booking.
  - **An order already paid for goes on whatever the trip owes.** While the booking is going ahead (booked, balance due or paid) the host can mark it, refuse it and refund it, and the guest can move or cancel it inside its window. Only placing a new order still needs the trip paid (D310).
  - **The trip alone never drops below GH₵1.** Its orders come on top. The floor used to cover both together, and with a large offer code the total could fall below the orders, which the database refuses.
  - **Bank transfers above the new total are raised to be paid back.** Only a person can send them, so a cheaper change on a company's booking on credit raises the same alert as an order that came off (D336): the amount once, in System → Payments and by email, and it goes down by itself if the stay costs more again. What came through Paystack is sent from the booking's page, as before.
  - `weather_change.total_after_pesewas` is the trip's own total, without its orders, both while the change is held and once it has applied. Nothing reads it yet; rows from before keep what they have.
- **Why:** a paid stay with a goodwill refund went back to "booked" when a stop moved a day. The host's phone then refused taps on food already paid for, "can't do" and its refund were refused, and the guest was asked for the money they had been given. A company's money above the new total was owed and nobody was told.
- **Replaces:** in D261 as fixed by #772, "a paid one goes back to confirmed with the rest to pay". In D312, that a refused item is refunded only on a paid or completed booking.
- **Not here:** a booking not yet paid with a goodwill refund, where the page and checkout disagree on what is left (#918).
- No migration.
