## 2026-12-27 — D421: A payer no reminder got to, once the tries are over, is one I can't reach

- **Decision (#1004):**
  - **While a refused reminder may still go, the row says nothing.** The site tries its own rounds again for six hours (D218), and an organiser whose Remind was refused has been told to try again (D399). Nothing claims it was sent, and nothing gives up on the payer yet.
  - **Once six hours have passed since it was first tried,** a refusal is a dead end, like a number with no route. A payer whose every reminder ended in one reads "I can't reach them: tell them yourself" to the organisers, the words a number from abroad already gets.
  - **One that goes takes it back:** a later round, or an organiser's Remind, that a channel took (or the outbox held) shows "Reminded" as before.
  - **One rule, one number:** `reminderReach()` and `refusedMayStillGo()` (`layers/booking/shared/utils/reminderReach.ts`) are what the sweep and the row both ask, so the six hours can't drift apart. It stays code, not a setting: it is the length of the retries (technical, `docs/code/55-business-rules.md`).
- **Why:** a refused text counted as "reached" for good. After the six hours nothing more was tried, and the row showed neither "Reminded" nor that the payer couldn't be reached, so the organisers had no reason to ring them before the deadline took the whole group's places (D178).
- **Replaces:** nothing. It finishes D218's "tried again for six hours, then left" for the organisers' view, beside D399's answer to a refused Remind.
