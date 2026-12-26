## 2026-12-26 — D390: A refund under GH₵1 is rounded up to GH₵1

- **Decision (Josh, 26 Dec 2026, #981: "round up to 1"):** Paystack sends no refund under GH₵1 ("Cannot refund less than GHS1"), so one that works out smaller goes back as GH₵1.
  - **Nobody pays the extra back.** `payment_refund.amount_pesewas` stays what was owed and `rounded_up_pesewas` is what was added. Every sum of what is kept or still to pay counts the first alone, so a company on credit (always asked again for what went back, D342) and a group sharing a bill are never asked for the added pesewas. A later cancellation starts from the same sum, so its terms don't take the added pesewas back either. What went to Paystack, its notices, the monthly totals' refunds, the receipt and what is left on the payment count both.
  - **When it can't be rounded up**, because less than GH₵1 of the payment is left, Paystack isn't asked. Card 8 says to pay it by mobile money and that trying again won't work.
  - **One Paystack refuses after it was rounded up** (its balance was low, say) is sent again from card 3 by typing what was owed or what went; both keep the two parts apart.
  - **Staff typing any other amount under GH₵1** (System → Payments) are refused, with why. They asked for that amount, so it isn't changed for them.
  - **Money going back onto a gift card** never goes through Paystack: exact, as before.
  - **Split over payments, each part is rounded by itself.** A refund of GH₵211.50 that takes 0.50 from a second payment sends 211.00 and 1.00.
- **A setting (D267):** System → Bookings → Small refunds: rounded up (the default), or listed for a person to pay by mobile money. GH₵1 itself is Paystack's limit, so it is code (`MIN_REFUND_PESEWAS`).
- **Why:** Paystack refused such a refund every time, so it stayed owed and listed for ever. Rounding up costs 82Brands less than GH₵1 each time.
- **Replaces:** nothing decided. Until now nobody had chosen, and each one failed.
- **Migration 0122** adds the one column, 0 for every refund made before.
