## 2026-12-26 — D359: A weather change holds the number it is priced for

- **Decision (#828):** D348 for weather changes.
  - **Priced, looked for, held and written alike.** The stop on the next day, one more night at the stay, and an indoor swap each take as many places as the quote that prices them counts, the count a new booking uses (`holdNeeds()`). That number decides whether the choice is offered, is held on the last yes, and is written on the stop with its words ("2 cars").
  - **A swap takes its own number,** never the dropped stop's: a car for four swapped for a meal priced for four holds four places; four places swapped for one table hold one table.
  - **No room for the new number: not offered,** with why when the next day has some room: "14:00 the next day hasn't room for 2 cars, which it now takes."
  - **Everyone sees a new number before they agree to it:** the guest beside the price, and the supplier, staff and the guest's messages in the change's own words: "now 2 cars (1 car booked)".
  - **Fixed when asked,** with the price: what a car takes later changes nothing for a change already asked (D268).
- **Why:** the choice was priced at two cars and held one, so the second could be sold to someone else, and the partner who had to send two still read "1 car". A swap held the dropped stop's number, so one place was held for four people, or a free table wasn't offered because it hadn't four places.
- **Replaces:** in D261, "the same places" held for the new day or the swap.
- **Not here:** a stop for part of the group, which is still counted for everyone (#829).
- No migration: the number is kept in `weather_change.quantity` and `priced`, both there already.
