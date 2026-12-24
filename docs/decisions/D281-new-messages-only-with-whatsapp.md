## 2026-12-24 — D281: Booking notices and reminders start with WhatsApp, and never look back

- **Decision (#43):** These messages are new and are sent only while WhatsApp is on: booking received and confirmed, the balance, two trip reminders, the morning of the trip and How was it? for guests; a new booking, a reminder a day before and a cancellation for partners. When WhatsApp can't deliver one it falls back to SMS and email like the rest, except How was it?, which is worth no text. Events are read from the booking's audit rows of the last two hours, not sent by the code that moves money. The days and hours are settings (D267).
- **Why:** #43 says until the number exists messages go as today, so new texts and emails can't start before it. Reading recent audit rows means switching on writes to nobody about an old booking, and a slow or failing message can never hold up a payment.
- **Replaces:** nothing. Push reminders (D149) and split payers' reminders (D218) carry on beside them.
