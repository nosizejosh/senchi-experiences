## 2026-12-19 — D264: Affiliates' shares are in the monthly totals as a cost beside partners, and come off kept
- **Decision (#609, the "left for later" of D228):**
  - **Two new figures** on Reports and in its CSV for Money OS (`hub/experiences`), by occasion like the rest: **affiliates owed** (affiliates' earnings on this host's bookings whose trip day fell in the month) and **affiliates paid** (those earnings by the day they were paid: their payout's day, or their own when marked paid by hand).
  - **Owed counts every earning, on a payout or not.** Earnings join a payout only when a month has ended and the affiliate's total reaches the smallest monthly payout (D228), so counting only those on a payout would leave a small affiliate's cost out of a month's kept for ever. (Partners' owed still counts stops on a payout, as D125 says.)
  - **Kept** is now takings less refunds, fees, taxes, partners owed and affiliates owed. A month with no affiliate earnings is unchanged.
  - **CSV:** `affiliates_owed_ghs` and `affiliates_paid_ghs` are the last two columns, after `taxes_ghs`, so a sheet that reads the earlier columns by position still reads them. The `kept_ghs` figure is the one value whose meaning changes.
  - Totals only: no affiliate's name, no booking code, no guest.
- **Why:** D228 put affiliates on the payout list but left the host's totals showing a Kept that ignored what 82Brands owes them, so Money OS would have overstated it by their shares.
- **Needs Finance before the CSV is copied into Money OS (the issue's condition):** where the two columns map in `hub/experiences`, and that `kept_ghs` now has affiliates' shares off. Until Finance confirms, the existing columns' positions are unchanged and nothing is written to Money OS from here.
- **Replaces:** D125's "kept = takings − refunds − fees − partners owed" (and D215's taxes) now also takes off affiliates owed; D228's "Left for later: affiliates in the host's monthly totals".
