## 2026-12-20 — D272: The launch terms, Paystack's fee and the largest transfer are settings

- **Decision (#659, D267):** three rules move from code to settings, each defaulting to how it was built:

  | Setting | Where | Default | Bounds |
  | --- | --- | --- | --- |
  | Launch cancellation terms: days and share for two steps, and the share closer than that | System → Themes (`rules.launch-terms`) | 14 days 100%, 7 days 50%, else 0% (D9) | days 1 to 90 and 0 to 89, shares 0 to 100% |
  | Paystack's fee in Ghana | System → Payments (`rules.paystack`) | 1.95% (195 hundredths of a percent; Paystack's published price, checked 20 Dec 2026) | 0 to 5% |
  | The largest payout Pay now sends as one transfer | System → Payments (`rules.paystack`) | GH₵20,000 (D12) | GH₵100 to GH₵50,000 (Paystack's own single-transfer limit in Ghana) |

  - **The launch terms never beat the partner's (D9):** a save is refused (422) when, on any day before the trip, the terms give back more than partners' default scale (`D9_PARTNER_SCALE`: they keep nothing 14 days out, half from 7, everything closer) lets us recover, or give back more for cancelling later. Stricter terms are allowed.
  - **A booking keeps the launch terms it was made under:** they are copied onto the booking at submit (`booking.launch_terms`, jsonb, nullable, additive: migration 0079). #659 said bookings copy them already; they copied the policy and each stop's own terms, but a booking whose occasion had no scale read the launch terms of the moment at cancellation, so the snapshot is new. A booking made before has none, which reads as the terms as built (`LAUNCH_TERMS`). Cancellation (`planCancel()`) and a weather swap's refund (`droppedRefund()`) read the stop's own terms, else the policy's, else the booking's launch terms.
  - **What guests and agents read says them:** the booking terms, every experience page and its questions (and so `llms-full.txt`), and Help's `{{launch-terms}}` (the help and manual stores build again when they change). They are part of the booking terms' version (D270), so a change asks a guest with the Book screen open to read the terms again.
  - **Changing the fee changes guest prices:** a net-rate product's guest price grosses the fee in (`guestPricePesewas()`), worked out when the product is saved, so each product moves when it is next saved; prices already shown and bookings made keep theirs, and a commission product's price is the partner's. The card says so, and so does the manual. Margins, rate-card floors (`floorPrice()`), affiliate shares (worked out when the trip is done) and the monthly totals' estimated fees count the fee from the change: it is Paystack's price, so it is set on the day Paystack's own price changes.
  - **The transfer cap** is read by Pay now (`sendPayout()`), the payouts page (whether Pay now shows, and its words) and the Payments test console's payout, which no longer has its own GH₵20,000 in its body check.
- **Why:** #659, batch 4 under #650 (D267).
- **Replaces:** `LAUNCH_TERMS` as the live fallback (it stays as the terms as built), `PAYSTACK_FEE_GH` as the only fee (it stays as the pure functions' default), `TRANSFER_CAP_PESEWAS` and the payouts page's and test console's copies of 2,000,000. The terms page's fixed "cancel 14 or more days before…" sentence.
