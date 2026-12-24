## 2026-12-24 — D286: A company with a booking on credit is reminded by email a week before its due day and the day after, once each

- **Decision (#633):** while money is left on a booking on credit (D254), its invoice goes again to the company's billing email, by itself:

  | Setting (System → Reminders) | Default | Bounds |
  | --- | --- | --- |
  | Before the due day | 7 days | 0 (never) to 30 days |
  | After the due day | 1 day | 0 (never) to 14 days |
  | From this time of day (Ghana) | 08:00 | 00:00 to 12:00, on the hour |
  | The one after, still up to this many days late | 3 days | 1 to 7 days |

  - **What it says.** The invoice's number, the booking's code, occasion and day, what is left, the due day and the pay link, with the PDF attached, as an invoice emailed by staff is (D255). It thanks a company that has already sent a bank transfer, because a transfer counts only once a sys-admin has seen it (D254). Never the guest's name or contact.
  - **When it doesn't go.** Paid, ended, or a partner hasn't said yes yet; and never on the day the booking went on credit. With no billing email, no invoice in force, or an invoice that no longer says the booking's total, it isn't sent: the booking's Company card says why, the history records it once, and it is tried each hour while it is still due, so putting it right is enough: the first until the day before the due day, the second within its days late. A booking put on credit less than a week before its due day, or a setting raised meanwhile, therefore still gets its first.
  - **Once each.** Claimed on the booking (`credit_reminders`) under its lock before anything is sent, so two servers send one. A refused email is tried again after an hour. One cut off by a crash, or to which the email service gave no clear answer, is never sent again (the card says it isn't clear that it went): a missed reminder is better than two.
  - **Through the outbox (D88)**, like every message: held until messages are live, unless the address is on the allowlist. Audited (**Reminder to the company**) with the invoice and the result, never the address.
  - **Owner:** the platform. 82Brands is the seller and carries the credit (D254), so it sets how companies are chased. As D274: from the next run, nothing kept on the booking but what was sent.
- **Not in this:** more than one reminder after the due day, SMS or WhatsApp to a company, and reminders for a company's bookings that aren't on credit (its booker gets the usual ones).
- **The smoke test has a fifth group, `company`** (taxes, companies, credit, company links; adds to D233): these checks took the money group past its 25 minutes, so its last ones never ran. The limit stays 25.
- **Schema:** `booking.credit_reminders` (jsonb, nullable; migration 0084).
- **Why:** #633. D254 told only the host when a company was late; the company itself heard nothing unless staff sent the invoice again.
- **Replaces:** D254's "automatic reminders to the company are a later issue (#633)".
