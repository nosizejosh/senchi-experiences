## 2026-12-27 — D462: A partner's ask, and the notices of an order from a flat, are on record before they are sent

- **Decision (#1007):** D398's rule for weather messages, in the four places it left out: a partner's ask on a new booking, a partner's notice of an in-stay order, the email to a host that nobody has seen an order, and the push to the host's phones.
  - **Emails and messages to a phone** get their own row in `message_log` first, are tried again after a stop or a refusal at D361's times, and the stop or the order is marked as told only when nothing is left to try.
  - **A person is told to call sooner than for the weather.** An ask has a deadline of hours, after which the booking is cancelled and refunded, and an order is for a time of day. So when nobody has it, an item in System → Payments, card 8, comes after an hour of refusals, or after half the time that was left when that is shorter. The tries go on meanwhile. Not when the partner's phone got it.
  - **The host's phones** have no row: a push service tells us nothing we could look up later. The order is marked after the push has gone, not before, so a stop in between sends it again within a minute, and a phone shows one, since the second takes the first's place. If no phone's service takes it, it is tried each minute until the owners are emailed instead.
  - **What was refused hasn't been heard.** An order moved or called off before its partner heard of it isn't followed by "New time" or "Not needed": they get the one notice, as it is now, or none.
  - **An order moved, so new again, and still not seen** is emailed about again. It was meant to be, but the email had the first one's key, so Resend dropped it for 24 hours.
- **Why:** each was marked as told before it was sent. A server that stopped then, or an email service that refused, meant the partner never heard, and at the deadline a paid booking was cancelled and refunded in full.
- **Replaces:** in D168, "claimed before it is sent", and that nothing is retried; in D310 and D311, "claimed before it is sent"; D398's "Not here".
- **Not here:** the partner's notice that an order's time changed or that it is off, and the host's push about the same (#1155).
- No migration, no setting: the times follow Resend's 24 hours and the partner's own deadline (D193).
