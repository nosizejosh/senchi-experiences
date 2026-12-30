## 2026-12-30 — D476: When a trip goes wrong there is one button for the kind of trouble, a runbook that opens, and a log of what was done

- **Decision (#1113, epic #1085):** beside each stop on the trip-day board, **Something's wrong** has six kinds: medical or safety, partner didn't come, vehicle broke down, weather, guest is late, complaint. Each opens an **incident** with its runbook's steps, who to ring, who could stand in, what the guest can have (D477) and the words to send.
  - **Medical or safety shows the emergency numbers and the nearest hospital first,** before a question, a step or money. They are on the page already, so they show with no signal; writing it down goes on behind them.
  - **Runbooks are content.** A sys-admin with two-step sign-in changes the steps, the message and the emergency numbers, and says why. Every version is kept, and an old one can be brought back. An open incident keeps the steps it began with.
  - **The first response is timed against R28:** from when somebody told us, which may be earlier than when it was written down, to a person taking it. If whoever writes it down doesn't take it, duty is called at once (D475). R28's playbook calls again when its 15 minutes are up; like the others it is off until switched on.
  - **Everything done is written down once,** by whom and when, and is an event in the one log without its words (D402, D427).
  - **It is closed with whose doing it was,** and opens a corrective action (D478, #1267): on the partner's record for a no-show, a breakdown or a complaint, on the product's for the rest, on nobody's for a late guest. The control room lists incidents beside a partner's refunds (R5) and a stop's ratings (R19).
- **The numbers (Josh, 30 Dec 2026):** the hospital is the VRA Hospital in Akosombo, and it can be changed. Nobody has rung any of the numbers yet, and the hospital's public listings disagree, so each says **Not rung yet** until somebody enters the day they did. 112 is first.
- **A hospital is only called near within 40 km** (a setting). For a stop in Accra the page says that none we know of is near and to ask 112, rather than sending someone to Akosombo.
- **What people type** can be about a guest, so the page asks for nothing about health, no event holds it, and it goes the night after the guest is forgotten. The kind, the times and whose doing it was stay.
- **Why:** when a boat doesn't come nobody should improvise, and a runbook nobody can change is soon wrong.
- **Replaces:** nothing. Builds on D474, D475, D451 and D478.
- **Migration:** `runbook_version`, `trip_incident`, `trip_incident_event`, row-level security on with no policy.
