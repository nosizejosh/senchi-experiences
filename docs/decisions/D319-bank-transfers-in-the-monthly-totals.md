## 2026-12-24 — D319: Companies' bank transfers are in the monthly totals, by the day they reached the account

- **Decision (#726):**
  - **Takings** are payments Paystack confirmed and companies' bank transfers (D254), each in the month the money arrived. **Refunds** include transfers 82Brands paid back (D287), by the day they left. A transfer that was reversed counts nowhere.
  - **Taxes in it** take each transfer's share of its booking's taxes, as Paystack's payments do (D215), and a payback takes its share off.
  - **Paystack fees** are worked out on takings less bank transfers (and, since D370, gift cards).
  - **Bookings and guests** count a booking paid by bank transfer alone.
  - **One new figure**, "Of it, by bank transfer": the part of Takings that came by bank. In the CSV it is the last column, `by_bank_transfer_ghs`, so a sheet that reads the earlier columns by position still reads them.
  - The bank's day decides the month, so one recorded or reversed late changes a month already copied. Record a month's transfers before copying it into Money OS.
  - **A limit:** while Finance settles cancelled bookings on credit by hand (D287's default), the app refuses to record a payback or a charge paid by bank on them. So a transfer paid back by hand stays in Takings with nothing in Refunds, and Finance adjusts that month by hand (#801). With **Invoice the charge** switched on, both are counted. *(Lifted on 26 December 2026: both can be recorded, D369.)*
- **Why:** since D254 a trip a company paid by bank added nothing to the month's takings or taxes, while its partners' share was counted as owed, so Kept read low by the whole trip.
- **Needs Finance before the next CSV goes into Money OS (the issue's condition):** the wording above, where `by_bank_transfer_ghs` goes in `hub/experiences`, and that takings, refunds, taxes, fees and kept now count transfers. Nothing is written to Money OS from here. The site takes no real bookings yet, so no month already in Money OS changes.
- **Replaces:** D125's "takings: payments Paystack confirmed", and D287's "the monthly totals count Paystack's money only".
