## 2026-12-31 — D491: A draft's words are changed and copied in the approvals inbox, and what somebody typed is never lost

- **Decision (#1271):** a kind can say that a field is **words**. The inbox shows a box for each message and saves them through the same `/edit` as an amount, so the change moves the seal (D451) and what was first written is kept beside it. Money stays as it was: an approver only makes it less.
  - **One can lead to what it is about** and, once approved, has **Copy** for words a person sends by hand. Both are read as the inbox is shown. They are not part of what is approved and not kept.
  - **The words to copy are asked for as somebody taps Copy.** Names go in only then (D239, D472), so the inbox, its emails and the event log still have `[contact]`. A quote is checked against the engine first, as on the lead's page: if its price has moved, nothing is copied.
  - **A form left open loses nothing.** The list refreshes each minute under it. A refresh that fails takes nothing away. When the draft changed meanwhile, the save is refused: what you typed stays in its box, a message you didn't touch takes the new words, and you press again. When somebody answered it meanwhile, your words are given back at the top of the page. The lead's page does the same for a change. Before, saving could go over somebody's change unseen: the page sent the newest seal, not the one you started from.
  - **A message already sent isn't offered again:** the inbox says when it was sent.
- **No switch of its own.** The boxes and Copy show only on a draft from an AI desk, and the desk that writes them is off until its tests pass and it is switched on (D435, D436).
- **Not in this:** sending from the app, and **I sent it**, which stays on the lead's page.
- **Why:** somebody who starts in the inbox had to go and find the lead to change a word, and again to copy it.
- **Replaces:** D472's "What the inbox lacks". Builds on D451, D472.
