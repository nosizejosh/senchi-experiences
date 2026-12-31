## 2026-12-24 — D332: A sold-out departure says so before the guest tries to book, from the slots booking reads

- **Decision (#734):**
  - **One read.** `readSlots()` gives each departure's places, sold and held, and both sides use it: booking and moving a booking read the slots they have locked; the planner, a product's page, the Stays door's things to do, the public API and assistants read the same rows without a lock. A unit test compares the two answers on 500 random days.
  - **Each departure on its own.** A day used to be open if the group fitted its largest departure, whatever was sold. Now each start time has its own places left. The planner lays a stop on one with room, and marks the others **sold out**, or **too few places** when some are left but not enough for the group. A day with none is locked, as a closed one is: "Sold out on Saturday 2 January".
  - **A product's page** lists the sold-out dates in the next 90 days (System → Bookings, the same window as closed dates), with the times when others still run that day. Sold out there means fewer places than its smallest booking takes. How many places are left is never said.
  - **A place held while someone pays counts as gone**, and shows again the minute the hold runs out, as for a stay's nights (D314).
  - **The guest's pick is never swapped.** If the departure they chose sells out before they book, booking refuses and names it. It never puts them on another time, and neither does the planner: a stop laid out at a time its partner doesn't run, or that has no room, says why, and Book asks them to change it.
- **Public API 1.5.0, additive:** `fullTimes` and `soldOut` on a quote's lines and on availability. `startTimes` lists departures with room for the group, or all of them on a full day.
- **Why:** #734. Guests chose a time, typed their details and learned at the last step that it had gone.
- **Replaces:** D314's "departures are still counted only at booking".
- **A day the host prices** is refused on a sold-out departure too, as it is on a closed day or a full stay: the page already says it can't be booked, and a request holds no places. The host can still add one to a quote.
- **Weather changes** price a swap with the same engine, so one is offered only where the departure has room for the group. **Staff** can still add a sold-out departure to a quote, as they can a closed day: partners hear of it as before.
- Not a setting (D267): what is sold is a fact, and the only number in it, how far ahead the page lists, is one already.
