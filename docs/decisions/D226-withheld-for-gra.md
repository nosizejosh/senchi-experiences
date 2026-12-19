## 2026-12-19 — D226: What was withheld is listed by the month it was paid and by payee, payments with tax withheld only
- **Decision (#555, as D216 asked):**
  - **System → Taxes → Withheld for GRA** (sys-admins) lists each month's withholding: paid payouts by the day they were paid, from every host, and affiliate payments by the day they were marked paid, in Accra's month.
  - **By payee:** a partner organisation is one payee, its affiliate earnings included when it is an affiliate too (D225); an affiliate that is a person is its own payee. One affiliate payment (its earnings marked paid together) counts as one payment.
  - **Only payments with tax withheld:** what was due on them is what the tax was taken on, so the due, the rate and the withheld amount agree. A payee below the threshold or exempt isn't listed.
  - **The day to remit:** the 15th of the next month. A CSV for Finance, payees and amounts only, never a guest or a booking.
  - **Not yet:** each payee's TIN, which a GRA withholding return asks for; partners have no TIN on record yet (#606).
- **Why:** D216: "The withheld total for each month is listed for Finance to remit to GRA, with the payee and the amount, never a guest." Finance files by the month the money was paid.
- **Replaces:** D216's "As built" line that the monthly withheld total wasn't built yet.
