## 2026-12-27 — D417: An organiser gets a traveller's number only by a tick

- **Decision (Josh, 27 December, #892: "yes"):** someone joining a trip can let its organiser have their number, to ring them on the day.
  - **The tick starts empty,** and says who gets the number and that it is for this trip only. They can untick it on the plan at any time, and the organiser is not given it again: a list open on their screen is read again within seconds.
  - **Only that trip's own organiser reads it,** signed in, approved, not paused and still in the plan, until a day after the trip (setting, 0 to 14 days). Each look leaves an event with a count, never a number (D402); one that can't be recorded gives nothing.
  - **Nobody else ever sees it:** not the group, not another organiser. Leaving the trip forgets it.
- **Why:** D160 promises that nobody sees your number. An organiser with 24 people at a bus stop needs to ring the one who is late, so the person decides.
- **Replaces:** for these trips only, D160's rule that no member's number is shown to anyone.
