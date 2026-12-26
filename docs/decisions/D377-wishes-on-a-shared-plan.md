## 2026-12-26 — D377: What a group would like from its host is kept on its shared plan

- **Decision (#868; answers what D354 left open):**
  - **Kept with the plan:** a wish written in the planner ("A massage", "A cot, please", "Travelling with 2 children") goes with the plan when it's shared (**Plan it together**), in `group_plan.wishes` (migration `0119`, one column that may be empty). At most ten, 200 characters each; one holding a card or ID number is left out, as from a note (D147).
  - **The group reads them, a reader doesn't.** Members see **Your wishes for your host** on the group's page, without who wrote each. Someone who only has the link, and a surprise's guest of honour, don't.
  - **Organisers change them,** in the planner (**Change or book**), as they do the plan: saved with **Save for the group**, or by themselves when they tap Book. An organiser's page that is out of date about the plan is still refused; the wishes alone don't move the plan's revision.
  - **They go with the group's booking** as the guest's note (D354): the server sends the plan's, whichever organiser's phone books. From then on, held or paid, they can't be changed on the plan, because a change there would never reach the host; if the booking lapses unpaid they can again.
  - **They are personal words, kept like the comments** (D260, D231): a member who leaves takes theirs, the plan's go with everyone's names, System → Guests and data copies and forgets a member's own, and the privacy notice says so.
- **Why:** the planner kept a wish on one phone. Sharing the plan dropped it, so a family that asked for a cot and then planned together arrived to none.
- **Replaces:** in D354, "a shared plan keeps none, so only what was written on this page goes".
