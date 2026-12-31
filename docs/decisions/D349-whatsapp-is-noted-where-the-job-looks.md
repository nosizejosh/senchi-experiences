## 2026-12-25 — D349: WhatsApp is noted where the job looks for work

- **Decision (#817):**
  - Once WhatsApp has a message about the weather (sent, no clear answer, or held by the outbox), it is noted in the message's own record too (`booking_line.weather_told`, `booking_line.move_answer_told`, `weather_change.told`), next to SMS and email. The jobs that tell guests find their work there, so each message is handled once.
  - `notifyGuest()` notes it, through an optional `noteWhatsApp()` on the caller's ledger, **after** the other channels have had their turn. A crash in between leaves the message to be looked at again; WhatsApp's claim in `message_log` still stops a second one. A text refused on an earlier run isn't tried again once WhatsApp has it, so its `failed` goes.
  - **Only on the day and time it was about.** If the stop moves while a warning or an answer is still going, nothing about it is recorded, by any channel, and an email or text not yet sent stays unsent: the new time gets its own.
  - **The suppliers of a change that was applied or ended** are looked for by themselves, not only beside the guest's message: with that noted, a crash before their emails started would have lost them. One that stops part way still does (#839).
  - **Not noted:** one still being sent (that job may have crashed: with only a phone it is taken up again after 10 minutes; one whose email went isn't, as before, #831), refused, or skipped: a text has it, or a later run must look.
  - Whether it arrived stays in `message_log`, and so does the text that covers one that didn't (D299). No migration: the three records are JSON.
- **Why:** the jobs looked only for SMS and email. With WhatsApp on, a guest with a phone and no email had neither, so an answer already sent was taken up again every minute for two days. Nobody was told twice, but a run takes 50, so old answers could hold up new ones, and the log filled up.
- **Replaces:** in D299, "WhatsApp's ledger is always `message_log`" for weather messages: it still decides, and the weather records now mirror that it went.
- **Not here:** split reminders, whose table takes only SMS and email (#830), and a WhatsApp message Meta put off to a number no text can reach (#831).
