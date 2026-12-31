## 2026-12-31 — D497: A desk outside the app reads ten kinds of thing or leaves a draft, and that is all there is

- **Decision (#1092):** research and writing desks that run outside the app get one narrow door, `/api/ops`, and the same as MCP tools at `/api/ops/mcp`, a server of its own beside the public one (D152).
  - **Ten tools, and no kind for an eleventh to be.** Six read: rules, measures, the control room's week, the pipeline, the atlas, and the desk's own tasks. Four leave something for a person: a draft, a task, a lead, an atlas entry. Nothing moves money, sends, publishes, changes or deletes.
  - **What it leaves is a draft by its own state,** written in our code and never taken from the call:

    | It leaves | In this state | Until a person |
    | --- | --- | --- |
    | A draft (new: `ops_draft`) | Waiting, in System → Ops access | copies it, then says Used or Drop |
    | A task | Waiting, under its desk in System → AI desks | does it |
    | A lead | Found; no owner, contact, value or next step | gives it an owner |
    | An atlas entry | Heard of; no pin, contact, rate or product | sends a scout |

  - **A call that brings what a person decides is refused** (400), not quietly trimmed: a stage, a status, a pin, a contact, a price, an owner.
  - **Nobody's contact in any answer.** Each reading names the fields it passes on. A lead's contact, next step and notes, an organiser's name, an entry's contact, rates, pin and notes, and who on the team owns a rule are not among them. Then every string has phone numbers, emails and codes taken out as it leaves, whoever typed it.
  - **No business is named beside its own figures.** What a company owes, or a partner's guests got back, comes as "A company" or "A partner"; in the week's statuses every business's name is taken out, and so are the words of a risk (R38), which somebody typed.
  - **An organiser is a person** (D239), so a desk can't add one, and reads "An organiser" for those we have.
- **A lead and an entry name the public page they came from.** The server never opens it (D471), and an address with somebody's number in it is refused.
- **The same thing isn't added twice.** An entry with the name and kind of one we have, in the same area or with either area not known, is refused (409), as a lead's name is. A lead read somewhere has no pin or phone, so it could never merge by itself (D453).
- **No more waits than a page shows:** 50 drafts, and 20 tasks under a desk. Past that a desk is told to wait for a person.
- **Proof:** `scripts/ops-check.mjs` reads every table whole before and after each of the four, and holds that one row in one table is all that changed. `tests/unit/ops/ops.test.ts` holds the list of tools and the functions they may use.
- **For Josh to read:** drafts have a place of their own rather than the approvals inbox. A yes there does something (D451), and nothing here is done by the app.
- **Why:** a desk that can only leave drafts can be wrong, or fooled by a page it read, and the most it spoils is something a person reads first.
- **Builds on:** D34, D152, D435, D437, D451.
