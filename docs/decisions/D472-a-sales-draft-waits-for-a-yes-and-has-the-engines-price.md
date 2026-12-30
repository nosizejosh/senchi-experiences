## 2026-12-30 — D472: A sales draft waits for a yes, is copied by a person, and has the quote engine's price or none

- **Decision (#1096):** the desk writes a first contact of three messages, a follow-up when a lead's step falls due (R13), and the message that goes with a quote (R14). Each goes to System → Approvals (D451).
  - **Always level 3, whatever the rule's level says.** Its door is *a message to someone new*, so there is no lower level for it to have. The only code that makes a draft ready is the approval's own.
  - **The app sends nothing.** A yes makes it ready. The person copies it, sends it from their own email, WhatsApp or LinkedIn, and says so. Saying the first was sent moves a found lead to Approached.
  - **A change is a new thing to say yes to.** The words are what the approval seals, so an edit moves the seal, and what the desk first wrote is kept beside it.
  - **No price but the engine's.** A first contact and a follow-up may have none. A quote is priced by `planDay()` on the server, with the company's own rate card, and every amount in it has to be one of those figures under its own name. A percentage off, another currency, a number nothing gave it, or no total is refused too. So is a person's change that breaks this: a discount is given on the booking (D144), not in a message.
  - **The price is asked for three times:** as it is written, as somebody says yes, and as it is copied. If it moved, that step is refused.
  - **What breaks a rule is asked for once more, then thrown away** and left as a task. It is never shown.
  - **Names stay here** (D239). The model writes `[contact]` and `[sender]`; they are filled in as a person reads or copies. The inbox, its emails and the event log never have them. An organiser's own name isn't sent either. A company's is.
- **Not in this:** sending from the app; and the quote itself, which the host still sends on the booking. That is what stops R14's clock, so a draft for a request already quoted is withdrawn.
- **What the inbox lacks:** it changes amounts, not words, so a draft is changed on the lead's page. Filed as a later issue.
- **Why:** the one thing worse than a slow quote is a wrong one in writing.
- **Builds on:** D35, D39, D88, D239, D414, D436, D440, D451.
