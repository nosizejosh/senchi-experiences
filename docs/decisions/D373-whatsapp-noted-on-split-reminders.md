## 2026-12-26 — D373: A split payer's reminder that went by WhatsApp is noted in payer_reminder

- **Decision (#830):** the rule of D349, for reminders to people sharing a bill. Once WhatsApp has the message (sent, no clear answer, or held by the outbox), `payer_reminder` gets a row for it, channel `whatsapp`, after the other channels have had their turn. The five-minute job, an organiser's **Remind** and "Reminded <time>" all read that table, so:
  - the first reminder is handled once, and the last one before the deadline goes;
  - Remind keeps its gap (6 hours by default), and the next one really goes.
  - A text refused on an earlier run isn't tried again once WhatsApp has the reminder, so its row goes.
  - Whether it arrived, and the text that covers one that didn't, stay in `message_log` (D299). One that wasn't delivered, with no text to stand in for it (a number outside Ghana that isn't on WhatsApp), counts as not sent for the organisers: "Can't be texted yet", no gap before another Remind, and Remind says they couldn't be reached when WhatsApp refuses the number at once.
- **Migration 0118** lets the table's channel check take `whatsapp`. It is dropped and put back wider in one transaction, and every row there passes it. The migration guard counts any dropped constraint (D173), so Josh labels the pull request.
- **Why:** a payer who gave only a phone had no row when WhatsApp reached them. The job took the first reminder up again every five minutes and never got to the last one, and a second Remind said "sent" while nothing went. At the deadline a missing share ends the whole group's booking (D178).
- **Replaces:** D349's "Not here: split reminders". D218's rounds and times are unchanged.
- **Not here:** a reminder Meta puts off to a number no text can reach is not tried again (#831, as for weather messages).
