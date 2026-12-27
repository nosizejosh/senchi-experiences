## 2026-12-26 — D391: What is left to pay is one sum, checkout's own

- **Decision (#918, #997, #998, #999; for Josh to check in the pull request):** the booking page, the back office, Today, reminders by push and WhatsApp, "Email their booking", receipts, the Change date box, invoices and checkout take what is left from one place (`whatIsLeft()`, `leftFor()` on the server).
  - **Paid the usual way:** the trip's price less what was paid for it, before refunds. Money given back as a goodwill was still paid, so nothing asks for it again: total GH₵526, GH₵263 paid, GH₵50 given back leaves GH₵263, everywhere.
  - **Not counted as paid:** a payment held to be sent back, one that was never the booking's (too late, or a second one), an in-stay order's, and what a cheaper weather change gave back. That last one came off the price: if the trip later costs more, the rise is owed in full (#998). Until it is sent, or if Paystack refuses it, it is still owed back.
  - **Any other refund staff make by hand is a goodwill.** That includes one made so that a cheaper day could be chosen: if the trip is later moved to a dearer day, that part isn't asked for again. The app can't tell the two apart.
  - **In shares:** each payer up to their share, as D288 has it.
  - **On a company's credit nothing changes in principle:** every refund is owed again, a goodwill too (D342). Now a cheaper weather change's refund counts as gone from the moment the change applies, sent, waiting or refused by Paystack (#925), so an order can't look covered by money that is going back.
  - **A paid booking, or one that has ended, has nothing left to pay** (a cancelled one on credit still owes its charge, D287).
- **What messages say is paid** follows the same sum: "Paid GHS 200.00 of GHS 200.00", with the refund told by its own receipt.
- **A second payment goes back even after a goodwill** (#997), in shares too: it stayed, and nobody was told. A refund staff send again by hand, of a second or late payment Paystack refused, stays that and is no goodwill.
- **A new date** is weighed against what is really theirs: money a weather change owes back no longer stops it (#999).
- **Bookings put back to booked before D360** by a weather change or a new date, though all was paid: migration 0123 makes them Paid again, by the same sum, with a line in their history. It is run once, changes no amount and sends nothing.
- **Why:** each place had its own sum. Checkout alone knew a goodwill isn't owed, so guests were asked, in writing, for money the pay page then wouldn't take.
- **Replaces:** in the code of D146, D149, D101 and D300, that what is left is the total less payments net of refunds; #899's rule for credit stays as it is.
- Migration 0123 (data only).
