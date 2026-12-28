## 2026-12-27 — D442: Areas are data, and one business is one prospect

- **Decision (#1102):**
  - **An area** is a name, a pin and a radius (0.1 to 100 km), opened, changed, closed and given its scouts by a sys-admin in System → Scouts. Closing one stops new prospects there; those already in it are still worked on, their pins put right included.
  - **A prospect** has a name, what it offers, a pin, a contact, a note, a status and its visits. It is filed under the open area of the scout's that the pin is in, the nearest middle when it is in two. A pin outside them all is refused.
  - **The same phone within 50 metres is the same business** (System → Scouts, 10 to 2,000 metres), whoever adds the second. Farther apart, one owner can have two places. A prospect with no phone is never a duplicate: two stalls can share a gate. Two scouts sending one at the same moment: one gets it. The scout is told it is theirs, and which; or only that another scout has it.
  - **A visit** is met, nobody there, they want to join, or they said no, and moves the status by itself. A visit is never changed. The status is what the visits say in the order they were made, so one sent late takes its place: it doesn't undo a newer answer, and isn't lost to a newer "nobody there".
  - **Made for a phone with no signal (#1103):** the phone makes each id, so one sent twice is one; each change names the version it was made on, and an old copy is refused with what it is now. (Since D443 a change names what the phone showed, not a version.)
  - **What they offer** is the eight kinds #1109 lists, in code until that issue makes them data. (They are since D454.)
- **Settings (D267):** the distance, how far past an area's edge a pin still counts (300 metres), and prospects one scout can add in a day (60).
- **Personal data:** a contact's name, number and the scout's note are read by their scout and by sys-admins, and are never in an event or a log. How long they are kept is #1139.
- **Why:** two scouts bringing the same partner means two payments and a confused partner; a rule on distance alone would merge neighbours in a craft market.
