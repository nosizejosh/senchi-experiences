## 2026-12-27 — D395: Whoever refunds by hand says what it is for: a goodwill, or a cheaper day

- **Decision (#1062, Josh, 27 Dec):** the refund form in System → Payments (card 3) asks what a refund is for.
  - **A goodwill:** never asked for again, as D391 has it.
  - **For a cheaper day:** made because a move can't go below what the guest has paid (D145). When staff then move the booking to a day that costs less, the refund comes off the price, up to what the price fell by. If the trip later costs more, that part is asked for again.
- **Which one the form starts on is a setting (D267):** System → Bookings → Refunds (was Small refunds), **a goodwill** by default. It is also what a refund sent without saying is. The choice is kept on each refund, so changing the setting changes none already made. Every refund made before this stays a goodwill.
- **Nothing is asked for in between.** Until the booking moves to a cheaper day the refund counts as a goodwill. The row keeps how much is off the price so far (`payment_refund.price_off_pesewas`, null for a goodwill), so two smaller falls take their part each. A move to a cheaper day never leaves a guest more to pay than before it.
- **On a deposit too:** GH₵263 paid of GH₵526, GH₵50 back, then a day at GH₵476: the guest pays GH₵263 more, GH₵476 in all. As a goodwill it would be GH₵213 more.
- **Paid in shares:** it comes off the share it was refunded to, so that payer has room for the cheaper day even if they had paid. A later rise follows the host's rule (D393).
- **Staff read it** in the Change the date box before they save, on the refund's line in the booking, and in the history.
- **If Paystack refuses the refund,** that money never went, so nothing is asked for it. Sent again for the same amount after some of it came off the price, it is that refund, whatever is picked.
- **Not affected (D193):** the refunds the app makes itself; an order from the flat, which has its own price; and a stay on a company's credit, where every refund is owed again (D342).
- **Why:** the app couldn't tell the two apart, so money refunded to make a cheaper day possible was lost if the day later changed to a dearer one.
- **Replaces:** in D391, "Any other refund staff make by hand is a goodwill"; D390's setting group is now called Refunds.
- The column came with migration 0124 (#921, D394).
