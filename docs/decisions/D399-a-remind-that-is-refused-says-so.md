## 2026-12-26 — D399: An organiser's Remind that was refused says so

- **Decision (#928):**
  - **"Reminder sent" only when it went,** or may have: a channel took it, the outbox held it, or a send was cut off before its answer came.
  - **When every channel that can reach the person refuses it for now,** the organiser reads "The reminder to Kwame didn't go just now. Try again in a minute, or tell them yourself." After **Remind everyone who hasn't paid**, the line names who theirs didn't go to.
  - **They can try again at once:** a refused reminder doesn't start the time between two (6 hours by default).
  - **Nothing sends it later by itself.** The organiser has been told and may have rung by then. The site's own reminders are still retried (D218).
- **Why:** a refusal was counted as "being retried", but no job retries an organiser's Remind, so they were told "Reminder sent to Kwame" when nothing had gone and nothing would.
- **Replaces:** nothing. It adds a third answer to D218's sent and "no way to text them".
