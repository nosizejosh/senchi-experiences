## 2026-12-26 — D361: Each supplier of a weather change hears the outcome, whatever stops part way

- **Decision (#839):**
  - **Each supplier's own outcome is kept** as it is known (`weather_change.told`, `supplier:<applied|ended>:<stop|stay|swap|dropped>`), beside the round's (`suppliers:<applied|ended>`). A later run tells only those a crash or a refusal left out.
  - **When it is tried again:** a round left `sending` or `failed`, 10 minutes after its last try and then less and less often, about 16 times in all, for 23 hours. Resend drops a repeat by its key for 24, so nobody is told twice. One the outbox held, or with no address or no email set up, is final.
  - **The same key with other words** (the brand or an owner changed between two tries) is refused by Resend. After a crash it counts as sent, since the first one went; after a clear refusal nobody can say, so it stays refused.
  - **Only what stands is told,** however late the try. "Confirmed" goes only while the booking is going ahead and the stop is where the change put it; "not going ahead" only while no later change of that stop has applied, and never once the change itself applied after all. Whoever isn't told for that is marked `out_of_date`. A partner whose stop was swapped away is always told.
  - **The history** marks a round with a refusal as a failure.
  - The times are code, not settings: they follow Resend's 24 hours (D193).
- **Why:** the round was marked before its emails went and as done whatever came of them. If the server stopped in between, or an email was refused, a partner whose stop had been swapped away could still expect the guests.
- **Replaces:** in D349, "One that stops part way still does (#839)".
- **Not here:** the asks themselves and the notice of a refund to send, which can be lost the same way, and telling a person when a day of tries has failed (#949).
- No migration: the record is JSON. A round left part way before this is told again whole, if it applied or ended less than 23 hours ago, so Resend drops the repeats.
