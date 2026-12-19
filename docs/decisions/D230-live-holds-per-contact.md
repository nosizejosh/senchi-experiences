## 2026-12-19 — D230: One contact keeps at most 3 bookings waiting to be paid on one product
- **Decision (#496):**
  - When a guest or an agent books (`POST /api/bookings`, `POST /api/v1/bookings`, the MCP hold tool), a booking that would hold places on a product is refused (409, "You already have 3 bookings waiting to be paid for <stop>. Pay for one, or wait for its 15 minutes to run out, then book again.", `data.heldCap` the products) when its contact already has 3 bookings waiting to be paid (`awaiting_payment`) with live holds on that product. Live means an active hold whose 15 minutes haven't run out.
  - **The contact** is the booking's phone (as it is stored, so `024 000 0004` and `+233 24 000 0004` are one) or its email (lower case): either matching counts.
  - **Checked in the booking's transaction**, after a transaction lock per contact (phone and email, in order), so two submits for the same person on different departures can't both slip under it.
  - **Not for a signed-in sys-admin** booking through the site, who books for people on the phone and in the smoke tests; agents are capped even when a sys-admin's session is used.
  - `LIVE_HOLDS_PER_CONTACT = 3` and `overHoldCap()` in `layers/booking/shared/utils/holds.ts`. Not a setting: it is a guard, not a business rule.
- **Why:** #359 (D172) closed the bypass of the address limits, but one real address may still make 10 agent bookings a minute, each holding places for 15 minutes: about 150 live holds, enough to tie up a day. Three lets a guest who starts over twice still through.
- **What it doesn't stop:** a caller who invents a new phone or email for each booking is held only by the address limits (10 a minute). Closing that needs a confirmed contact before places are held (a code by SMS), which costs a step for every guest; left until abuse is seen.
- **Replaces:** Nothing.
