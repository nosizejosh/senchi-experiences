## 2026-12-24 — D319: Companies' bank transfers are in the monthly totals, by the day they reached the account

- **Decision (#726):**
  - **Takings** are payments Paystack confirmed and companies' bank transfers (D254), each in the month the money arrived. **Refunds** include transfers 82Brands paid back (D287), by the day they left. A transfer that was reversed counts nowhere.
  - **Taxes in it** take each transfer's share of its booking's taxes, as Paystack's payments do (D215), and a payback takes its share off.
  - **Paystack fees** are worked out on what came through Paystack only. So **Kept** is right for a booking paid either way.
  - **Bookings and guests** count a booking paid by bank transfer alone.
  - **One new figure**, "Of it, by bank transfer": the part of Takings that came by bank. In the CSV it is the last column, `by_bank_transfer_ghs`, so a sheet that reads the earlier columns by position still reads them.
  - The bank's day decides the month, so a transfer recorded late changes a month already copied. Record a month's transfers before copying it into Money OS.
- **Why:** since D254 a trip a company paid by bank added nothing to the month's takings or taxes, while its partners' share was counted as owed, so Kept read low by the whole trip.
- **Needs Finance before the next CSV goes into Money OS (the issue's condition):** the wording above, where `by_bank_transfer_ghs` goes in `hub/experiences`, and that takings, refunds, taxes, fees and kept now count transfers. Nothing is written to Money OS from here. The site takes no real bookings yet, so no month already in Money OS changes.
- **Replaces:** D125's "takings: payments Paystack confirmed", and D287's "the monthly totals count Paystack's money only".
