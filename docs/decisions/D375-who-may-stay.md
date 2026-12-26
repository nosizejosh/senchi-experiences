## 2026-12-26 — D375: A stay says whether it takes children, and its cots

- **Decision (#866; answers what D352 left open):**
  - **On a stay's page in Catalogue, Who it suits:** **Who may stay** (Anyone, the default, or Adults only) and **Cots** (Not said, the default; None; or 1 to 10). Kept in the stay's fit (`product.stay_fit`, D263) as `adultsOnly` and `cots`, so no new column and no migration.
  - **With children coming, a stay for adults only is never offered:** not on the Stays door, in the calendar or its prices, nor in the planner's suggestions. It is said, not hidden: the door says what it left out ("I've left out 2 stays: they're for adults only."), a stay's own page says it can't take them and leads to stays that do, and the planner says why it changed the stay.
  - **Everyone reads it before choosing:** a stay's page says "adults only" under Guests, and so do the public API (1.6.0: `adultsOnly`, `cots`) and the records assistants read.
  - **Cots are words, not stock.** With None, a guest who asked for a cot is told there isn't one, to bring their own. With a number, that it has one and I'll ask the host. With Not said, as before (D354). They aren't counted by night: the wish still goes to the host.
  - **A cot means a baby,** so asking for one leaves out stays for adults only too, with no children said.
  - **The AI concierge reads both fields** where it looks things up, and is told not to suggest an adults-only stay to a family.
  - **Not yet:** a group's shared plan and a shared link don't carry the children (#868 brings the plan's wishes), and children said in the planner's own talk bar or Tell me aren't counted (#957).
  - **Children are what the guest said in When and who.** The planner reads them back from the plan's wishes ("Travelling with 2 children"), so there is one place they are kept. Booking doesn't refuse on it: a guest who takes the wish off has said none are coming, and the host reads the note.
  - **F2 and F3 are for couples** (the brief): adults only in the test seeds. The seed fills only a stay with no fit, so on the test site they are set in Catalogue.
- **Why:** When and who (#827) asks about children and a cot, and no stay could answer: a parent and a child were offered a flat for couples.
- **Replaces:** in D352, "No stay says yet whether it takes them".
