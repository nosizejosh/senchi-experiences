## 2026-12-24 — D288: A group paying in shares can have a weather change, and System → Weather says who pays what is more

- **Decision (#642):** D261's weather changes (the next day, or an indoor swap) open to bookings paid in shares (D177). **Groups paying in shares** in System → Weather has three choices:
  - **Not offered: ask a person** (the default, as D261 built it).
  - **Offered: the organiser pays what is more.** One payment, by whoever booked; only their share grows.
  - **Offered: each pays their part.** What is more is divided by share, to the pesewa.
- **The organiser asks**, on the booking page, as for any booking. Partners answer as before. The choices say who pays, and the organiser's own part.
- **When each pays their part:**
  - The parts are fixed on the last yes, by the shares as they stand. Only people still in the split are asked: a covered or dropped share isn't. A part under the smallest share (System → Groups and split payment) goes to the organiser.
  - Everyone but the organiser is told theirs once, by text and email, with a link to the group's plan, where they pay it. The plan shows whose parts are in; amounts follow the same rule as shares (D217). The booking page only counts the parts, because every payer's receipt links to it.
  - A second payment of a part already paid goes back; it never pays someone else's.
  - **A paid part waits.** It counts as nothing on the booking, and the change goes ahead only with the last part. The organiser can pay everything still open; if someone paid theirs meanwhile, the extra goes back by itself.
  - **A part missing at the deadline** (24 hours by default): nothing changes, the places go back, and every part paid is refunded in full by itself within a minute or two. The same if the booking ends or the places go. One that lands afterwards goes back too.
- **Money back, under either choice:** every share shrinks in proportion to the new total, and each payer gets back what they paid above their new share: their own money, never someone else's (D179). It is still sent by the host's owners and admins with two-step sign-in, once, as one tap for the whole group (D104). Until it is sent, it no longer counts toward anyone's share, so nobody is asked for less because of it. If the booking is cancelled first, that money goes back to its payer with the cancellation, whatever the terms keep.
- **Fixed guarantees (D193), not settings:** the shares always add up to the total; every part is worked out on the server; a change applies only once the server has checked every payment with Paystack; a part is kept only if the change went ahead.
- **A change keeps the choice it was asked under** (D268), like its other rules.
- **Not in this:** the stops listed on the group's plan stay as they were planned; the plan says what changed, and the booking page shows the day as it is now (#753).
- **Schema:** `weather_change.parts`, `weather_change.backs`, `payment_refund.weather_change_id` (nullable) and `payment.covers_rest` (false by default), all additive (migration 0086).
- **Why:** #642. D261 left who pays to the organiser, so a rained-off group had to be arranged by a person each time. Both answers are fair in different groups, so it is a setting; it starts off because each is new money behaviour.
- **Replaces:** D261's and D268's "a booking paid in shares asks a person", when the setting is on.
