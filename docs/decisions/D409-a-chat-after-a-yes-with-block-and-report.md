## 2026-12-26 — D409: People around, the second part: a chat after a yes, with block, report and a queue a person reads

- **Decision (#982, slice 2 of D384; the canvas "People around", the chat and safety screens):**
  - **A chat opens with a yes,** between those two only, on our page. It lasts while the yes does and both are around: either turning it off, a trip over or cancelled, a block or a report closes it.
  - **Numbers, emails, links and handles are taken out before a message is kept,** and kept nowhere, so nobody can read them later, an admin included. Both are told something was left out. Spelled-out numbers are caught too; someone set on it will find a way, so this isn't the protection.
  - **Block and report are on every message and at the top.** Reporting blocks too. A block holds for the two people, on any trip, by the number or email they booked with, and a guest can't undo it.
  - **Whoever is reported is hidden at once,** on every trip of theirs, their tables with them, until an admin has read the chat and chosen: seen again, or kept off. Kept off can be put right; seen again takes a new report to turn round.
  - **Nobody is told that they were blocked or reported.** The other person reads "isn't around any more", the same as for a cancelled trip. Whoever is reported reads that People around is paused for them "while a person here looks at something": with one chat, saying "reported" would say by whom.
  - **A closed chat can still be read and reported by either,** after the trip too, since what goes wrong may go wrong on the day. The booking keeps the way to it.
  - **Reports are read in System → People around** by sys-admins. The list has no words of a chat; opening one is in the audit log; settling one needs it opened, two-step sign-in and a reason. Admins are told as they are of money that needs attention (email, and WhatsApp or text), with the reason given and never who.
  - **Kept as long as the rest** (30 days after the trip, a setting), but a chat with a report nobody has read waits for it, and until then the guest's data can't be cleared on request either. The report's reason and outcome, and who blocked whom, stay with the booking. A guest's own copy has what they wrote and reported, and not that somebody reported them.
- **Still off.** `REPORTS_BUILT` is gone. The live site now needs two settings in System → Planner: the switch, and **The lawyer has said yes** (Not yet by default). Turning either on takes two-step sign-in and a reason, and is Josh's.
- **Why two settings:** Josh keeps it off until the lawyer's row is answered. A switch alone would leave that to memory.
- **Not here:** a message for each new chat message (the booking says how many are new); matches without a table, and Plan something together (slice 3).
- **Replaces:** in D387, `REPORTS_BUILT` and "chat, block, report and its queue (slice 2)".
