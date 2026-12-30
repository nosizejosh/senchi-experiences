## 2026-12-30 — D474: A stop with no answer is a breach of its own, and what chases it is a playbook

- **Decision (#1112, epic #1085):** the trip-day board, **Trip days** in 82Brands' own menu, shows today's and tomorrow's trips to whoever is on duty: each stop's yes, its driver, its weather and what is left to pay. What chases a missing answer is four playbooks (D449), not a timer of its own.
  - **R26** (every stop confirmed the day before): at 18:00 the partner is asked again (`stops-chase`), and at 20:00 whoever is on duty is called (`stops-call`) with who could stand in.
  - **R27** (the driver with the guest by 08:00): at 07:30 the driver's details go to the guest, or whoever runs the pick-up is asked who is driving (`drivers-chase`); at 08:00 whoever is on duty is called (`drivers-call`).
  - **One stop is one run.** The measures now have a part for each stop, so a yes ends that stop's run and nobody else's. A chase that finds an answer, a cancelled stop or an undone run sends nothing.
  - **Asked again** every hour, three times at most, by default. The follow-ups are jobs asked for when the one before goes, never a job each minute (D465).
- **A pick-up before 08:00 is looked at the evening before** (18:00, and the call at 20:00). R27 as written would have asked for the 05:30 airport run's driver at 07:30. Both times are new limits of R27.
- **A driver somebody enters goes to the guest whatever the switches say:** at once today or tomorrow, else at 18:00 the day before. A change is sent again; the same details aren't. The switches are for chasing details nobody has given.
- **Looked at on the minute.** The playbooks' look is hourly at :52, so each look asks for one more at any time of day it will pass before the next. The two measures are worked out again as it looks, not read from the hour before.
- **Off, and at level 1, like every playbook** (Josh, 28 Dec 2026). Until R26 and R27 are at level 2 these write tasks: a person presses **Do it**. Level 2 opens after 20 tasks done as they were written. This change leaves that as it is.
- **Who a message goes to is never in a request.** The partner's own number and owners, the booking's own guest, the roster. A partner and the team read a stop and a code, never a guest's name or number. A guest's number on the board is opened by itself, and each look is written down (D425).
- **WhatsApp off,** each goes by text and email as other notices do. Four templates are new: `partner_chase`, `driver_ask`, `driver_details`, `duty_page` (words approved by Josh, 30 Dec 2026).
- **Why:** a trip fails the evening before, when nobody noticed the one stop with no answer. The rulebook already had both limits, so the chasing belongs where they are changed, switched off and undone.
- **Who opens the board:** sys-admins, and whoever of 82Brands' team is on the roster (D475). Not hosts: it is the platform that answers for a trip.
- **Replaces:** R27's single time of day. Builds on D449, D430 and D299.
- **Later:** the guest's live-day page and the morning message still give the partner's business number, not the driver's own.
- **Migration:** `duty_person`, `duty_day`, `duty_call` and `trip_driver`, row-level security on with no policy.
