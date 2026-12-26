## 2026-12-26 — D393: When a group paying in shares is moved to a dearer day, the shares follow, and a setting says who pays

- **Decision (#965; the issue leaves who pays open, so the default is Claude's, for Josh to confirm in the pull request):** moving a booking paid in shares (D177) to another day changes the shares in the same save, so they always add up to the trip's new total.
  - **Dearer: who pays is a setting (D267).** "When you move a booking a group pays in shares to a dearer day, what is more is paid by": **the organiser who booked** (default), or **everyone still paying, by their share**, as a dearer weather change can be (D288). A host rule with 82Brands' default, in Group size and Today. It is read on the day staff move the booking.
  - **Why the organiser by default:** they are who staff agreed the new day with. Nobody is asked for money for a change they may not have heard of, and the organiser can still collect it as they like.
  - **Cheaper:** it comes off what is still to pay, in proportion. Nobody's share falls below what they have paid: a move refunds nothing (D145). A day that costs less than the group has paid is refused, as before.
  - **Staff read whose share changes, and by how much, before they move**, and the history keeps it by payer number. If that changed meanwhile, nothing moves and the box shows it again.
  - **An order from the flat stays apart (D310):** it is its guest's own, and neither pays a share nor is asked for in one.
  - **Who is told:** as with any move, the move itself sends nothing; staff tell the guest. Each payer finds the amount and a Pay button on the group's page (the organiser on the booking page too), and an organiser can tap Remind. **New messages:** the app's reminders a week and a day before the balance date now go to whoever still owes on a split paid all at once too, so when that date is within a week the first goes within minutes of the move. A new day so close that all of it is due at once has no balance date: nothing goes by itself, and Remind says to pay by the trip's day.
- **A split paid all at once** has a balance only this way. Once a booking is confirmed, what is left of the shares is collected by the balance date, as after deposits (D192): Remind, covering someone's share and taking someone out work then too.
- **Fixed guarantees (D193):** the shares add up to the total; the server works them out under the booking's lock; a covered or dropped share is never asked for more.
- **Not in this:** a quote being paid in shares still can't be moved (D222). A payer who already had the week-before reminder for the old balance date doesn't get it again for the new one (#1000).
- **Why:** the total rose and the shares didn't, so every payer's page said they had paid, and the difference was owed by nobody.
- **Replaces:** in the code of D145, that moving a booking leaves its shares alone.
- No migration.
