## 2026-12-30 — D479: A fix is shown to have held only where something was measured; a failure from before it says nothing

- **Decision (#1126):** 30 days after a record closes it is looked at again. The 30 is the days R37 leaves between closing one and checking it, so there is no second number.
- **If the same thing happened again** after it closed, the record **opens again at once**, without waiting for the day: another round, from the first step, with every clock from now. What the last round did stays on it, and is what it goes back to when the failure turns out not to have happened.
- **A rule crossed again** after a fix needs only one more crossing while the earlier ones are still inside the window: that is the third in 90 days, the same trigger again. Further on it starts from nothing.
- **When it happened counts, not when it was told.** A guest who rates today a trip from before the fix is added to the record and doesn't open it.
- **Silence isn't proof.** The app says a fix held only when something since could have shown it failing:

| Opened by | It held when, since it closed |
| --- | --- |
| A rating | somebody went, and rated the same stop higher |
| Money back, about a partner | the partner's stops came and went on bookings that stood |
| A rule | the rule was worked out, and is inside its limit now |
| A test in person | it was tried again and is good to sell |

  With none of these, and always for a chargeback, a security finding, a wrong AI answer and an incident, **its owner is asked**, once, and says how they know. Until they are asked, nobody can press **It held**: the app is still looking. Nor when a rule went over its limit after they were asked. If the proof comes before they answer, the app closes the question.
- **A rule still over its limit doesn't pass.** After a fix its days are counted again from the next one, so one that never came back inside opens its record again after 14 more. Until then the check waits, and so does one whose source couldn't be read this hour.
- **An owner can say it came back** on any day after it closed.
- **Three records with one cause** within 90 days open a task to look at them together (settings). The cause is chosen from a fixed list so that it can be counted. "Something else" never counts: two of them have nothing in common. A record counts once for a cause, and still counts after it came back. Doing the task needs what was found, and starts the count again.
- **Why:** the issue asks for an automatic check "where a measure exists". A stop nobody booked has no bad ratings either, and calling that a fix would be the kind of green the control room refuses (D446).
- **Replaces:** nothing. Builds on D478.
