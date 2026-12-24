## 2026-12-24 — D287: When the host can't do an order, that item goes back in full

- **Decision (#66):** anyone on the host's team can say **I can't do this**, with a reason and a confirm, until the item is done. The guest reads the reason at once. The line is declined, its places go back and the booking's total drops by the item's price, which is owed back in full.
  - **Who sends the money:** an owner or admin with two-step sign-in (D104). If that is who says no, the refund goes at once. Otherwise it is owed: Today and the host app ask for it in red, 82Brands' attention list has it, and the guest reads "coming back to you; your host is sending it", never "refunded", until it is sent.
  - The refund is that item's price on that order's payment, reserved under the booking's lock, so two taps send it once.
  - The guest can't cancel a paid order themselves: they ask a person (#724).
- **Why:** the caregiver has to be able to say no without waiting for an owner, but money leaving needs the same check as everywhere else.
- **Replaces:** nothing.
