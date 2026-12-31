## 2026-12-31 — D502: Meta's spend is read each morning, and the app can pause only the ad set named for a campaign

- **Decision (#1097):** with a token and the ad account's number set, and Channel cost on, the app reads what each logged ad set spent, and can turn that ad set off or on. Without them everything works on what is typed, and the app only suggests.
- **What a person typed stands.** Meta fills the days nobody entered. It is kept apart, in `ad_spend`, and joined where the rules read the entries, so R2, R3, R8 and R30 count it with no change of their own. What was read stays counted after Channel cost is switched off: the money was spent.
- **A day Meta leaves out is 0 only for an ad set it has just shown us.** Refused access, it leaves days out in the same way, and that must not read as nothing spent. Anything that doesn't read as one amount a day is refused whole.
- **An ad set logged again is the newer campaign's from its first day,** so a day is never counted for both. An ended campaign is read until a day cost nothing, since ending it here stops nothing at Meta.
- **Meta not answering for two mornings is told to the team, once.** Without its spend no campaign can be over, so the rule itself would stay silent.
- **Dollars are counted at the rate in System → Concierge,** the one dollar rate the app keeps, on the day they are read. An account in any other money but cedis is refused, not guessed.
- **R8's playbook, "A campaign costs too much",** is off to start, like the others, and at R8's own level. At level 2 it pauses the ad set by itself, tells the owner, and offers an undo.
  - **Where the app can't pause it** (no ad set named, no token, or Meta refusing) it is a task whatever the level: an action can now say that only a person can do it. At level 3 too, since a yes to something the app can't do would be worth nothing. Done by hand, it doesn't count towards the 20 that open level 2: it says nothing of how well the app would do it.
  - **A pause counts once Meta says it is off,** read back after the change. If it isn't, the run says it didn't work.
  - **Not behind a one-way door:** a pause spends nothing, writes to nobody and can be put back. **Its undo spends again,** so it is a person's, with two-step sign-in, as every undo is (D449).
  - **Only the ad set named for that campaign, in our own ad account.** Budgets, ads and every other ad set are never touched.
- **The token** goes in a header alone, never in an address, an answer, a log or a table. Meta's own words are never passed on: a refusal is one of ours, by its code. The page names what is missing, never a value.
- **The hard block that keeps Meta's address to WhatsApp's sender (D88) has one more file, held to more than a sender is:** one request, no word of a message, and nothing it can post but on or off (`one-way-doors.test.ts`).
- **Not proved against Meta itself.** There is no ad account to try it on yet. The adapter is proved against a stand-in built from Meta's reference as it was on 31 December 2026, so the first connection is tried on staging by reading alone, with the playbook off (`docs/code/90-channel-cost.md`).
- **Why:** a campaign that overspends does it at night and at weekends, when nobody types anything in.
- **Builds on:** D88, D432, D449, D501. **Extends** D449's levels with a task at any level where the app can't act.
