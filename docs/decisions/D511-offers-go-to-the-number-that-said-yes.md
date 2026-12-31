## 2026-12-31 — D511: Offers go only to the number that said yes, by its latest answer

- **Decision (#1099, D32, Data Protection Act 2012):** a come-back message goes to a booking's number only when a "Tell me when" sign-up with **that same number** ticked offers, with its date.
  - **The latest sign-up counts.** One later without the tick takes the yes back, whichever occasion it was for.
  - **A sign-up changes only its own number's answer (#1347).** Before, one by another number with the same email changed the first number's, and the second was kept nowhere.
  - **The words ticked must name WhatsApp** (as texts must be named for a text, D339).
  - **A yes to an email address isn't a yes to a phone,** even when one booking has both.
  - **Not** when the sign-up was forgotten, after a STOP, or when they turned our marketing off in WhatsApp itself.
  - One query decides (`agreedAndDue()`), and it is asked again as each message goes.
- **What is kept:** a keyed hash of the number, the trip, and when we wrote or they replied. The privacy notice says so. Forgetting a guest removes it; after a reply the hash alone stays, as it does for a STOP, or the messages would start again. A guest's copy has it.
- **What this means today:** booking never asks about offers. The PRD has "a separate, unticked box for offers" at booking (User flow, step 5), and it was never built. So these rules reach only guests who also joined a "Tell me when" list and ticked offers there: very few. The missing box is #1331; nothing here has to change when it comes but the query, in one place.
- **Why:** D32 made offers separate and unticked so that a yes means something.
- **For the lawyer:** the new sentence in the privacy notice, and whether an offer about a past trip needs more than this tick.
- **Replaces:** how `POST /api/interest` finds an earlier sign-up: by phone or email, whichever matched.
