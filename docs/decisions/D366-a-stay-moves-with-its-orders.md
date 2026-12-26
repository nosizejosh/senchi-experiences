## 2026-12-26 — D366: A stay moves with what its guest ordered in the flat; what the menu doesn't offer then is cancelled and refunded

- **Decision (Josh, 26 Dec 2026, #793: "Move them, refund the rest", and no move once something is served):** staff can change the date of a stay whose guest has ordered in the flat.
  - **What moves:** each thing still to do goes by as many days as the stay, at the same time and at the price paid, where the menu offers it then: on the menu, open, with room, its notice ahead, inside the new stay. The host has it as **New** again, as when a guest moves it (D338).
  - **What can't** comes off the booking and goes back in full, as a thing the host can't do does (D312). The guest reads "Off, as your stay moved. It isn't offered on your new dates."
  - **Staff see both lists, with the amount, before they move.** The move names what it was told goes back; if that changed meanwhile, nothing moves, nothing is refunded, and the box shows the new lists.
  - **Who sends the money:** at once when whoever moves the stay has two-step sign-in (D104, D312). Otherwise it is owed, in red on Today, until an owner or admin sends it. That holds too when the new days cost more and the stay is part paid again.
  - **Refused:** once anything is on its way or done, since the stay has begun, naming it; and while the guest is paying for an order. An order let go unpaid whose payment comes in after the move goes back in full.
  - **A setting (D267):** "When you change the dates of a stay that has orders": they move with it (default), or the change is refused. A host rule with 82Brands' default. It is read on the day staff change the date.
  - **The trip's money stays apart (D310):** the new day is priced, and "costs less than the guest has paid" is judged, on the trip alone. An order that came off counts for nothing from that moment, its refund sent or not: it neither hides what the trip still owes from the guest nor pays it (`towardTotal()`).
  - **The trip's own stops take their places first.** An order for the same departure that no longer fits beside them is refunded; it doesn't stop the move.
  - **"They're in" belongs to the days it was tapped on (#954).** After a move the host app has the guest still to arrive, and a tap made with no signal before the stay's new first day doesn't count.
  - **Who hears:** the host's phones, and a partner who had been told to come: the new time, or not to come. Staff tick that every partner agrees, a partner's order included.
- **Not in this:** a stay on a company's credit, which can't change its date here at all (D254). Today's list of balances, "Send their booking" and the WhatsApp balance reminder still count an order's money until its refund is back: with the other such sums in #918.
- **Schema:** `stay_order_item.stay_moved_at` (migration 0116, adds only): `cant` with this set is neither the host's no nor the guest's.
- **Why:** guests can order only from the day they arrive, so this is a stay put off on its first day, an illness or a car that broke down. Refusing left staff to cancel everything and book it again.
- **Replaces:** in D310, "a stay with orders can't be moved to other dates"; D338's "moving the whole stay … is still refused (#793)".
