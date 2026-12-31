## 2026-12-26 — D359: A weather change holds the number it is priced for

- **Decision (#828):** D348 for weather changes.
  - **Priced, looked for, held and written alike.** The stop on the next day, one more night at the stay, and an indoor swap each take as many places as the quote that prices them counts, the count a new booking uses (`holdNeeds()`). That number decides whether the choice is offered, is held on the last yes, and is written on the stop with its words ("2 cars").
  - **A swap takes its own number,** never the dropped stop's: a car for four swapped for a meal priced for four holds four places; four places swapped for one table hold one table.
  - **No room for the new number: not offered.** For the next day the server's answer says why ("14:00 the next day hasn't room for 2 cars, which it now takes."); the guest's card shows only what is on offer, as before.
  - **A new number is said before anyone agrees to it,** for the moved stop and for one more night at the stay: to the guest beside the price, and to the supplier, staff and in the guest's messages in the change's own words, "now 2 cars (1 car booked)", "now 2 rooms (1 room booked)".
  - **Fixed when asked,** with the price: what a car takes later changes nothing for a change already asked (D268). One asked before this went live goes by its priced units, which are the same number.
- **Why:** the choice was priced at two cars and held one, so the second could be sold to someone else, and the partner who had to send two still read "1 car". A swap held the dropped stop's number, so one place was held for four people, or a free table wasn't offered because it hadn't four places.
- **Replaces:** D261 as it was built, which held the number the stop was booked with for the new day and for a swap; D261 itself doesn't say how many.
- **Not here:** a stop for part of the group, which is still counted, and now said, for everyone (#829); how many a swap is for, in the ask to its supplier (#900); two stops on a last day that each ask for one more night (#901).
- No migration: the number is kept in `weather_change.quantity` and `priced`, both there already.
