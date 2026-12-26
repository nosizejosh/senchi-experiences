## 2026-12-25 — D348: A moved booking holds the number it is priced for

- **Decision (#809):**
  - **Priced and held alike.** Changing a booking's date prices its stops from the catalogue as it is now. If a car, a group or a room takes fewer people than when it was booked, more are needed: that number is booked on the new day, as well as priced, and the stop says it ("2 cars"). If fewer are needed, the rest go back. Both come from the quote engine's own count, the one a new booking uses; each flight on a pick-up counts its own cars.
  - **No room for the new number is a refusal**, even where the old number would fit, saying why: "No room on the new day for Airport pick-up, which now needs 2 cars (1 car booked)." Nothing changes.
  - **A kept price keeps the number it was sold with** (a price staff set, or **Keep today's price** ticked), priced and held alike. It moves even where the partner has only that one car or room. Holding more than the stop says would leave the partner paid for one car and the day short of two.
  - **Staff see it before they move**: the preview names each stop whose number changes, in both cases, so they can agree it with the partner.
- **Why:** the new day was priced at two cars while one was held, so the second could be sold to someone else, and the stop still said "1 car" to the partner who had to send two.
- **Replaces:** D145's "the same places booked on the new day's".
- **Not here:** a weather change to the next day or a swap (#828), and a stop for part of the group, which a move counts for everyone (#829), a stay on two lines after a weather change's extra night (#834), and what a partner is paid when a stay's rooms change (#835).
