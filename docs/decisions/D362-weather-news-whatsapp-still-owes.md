## 2026-12-26 — D362: Weather news WhatsApp still owes the guest is tried again

- **Decision (#831):**
  - When Meta says to wait and no text covered it, or a send crashed part way, a warning, a move's answer or a change's step is **tried again 10 minutes after the last try**, and no more often however long Meta says no. The minute's jobs look in `message_log` for it, as the other notices do (`toTell()`, D300), besides their own records.
  - **Only news that still stands:**
    - a warning before the stop starts, while the forecast saved on it is still over the line, and not once the guest kept the time or asked to move;
    - a move's answer for two days, as before;
    - of a change's steps, only the latest: "pay by six" never arrives after it has ended.
  - **Not to a number that replied STOP.**
  - An email that already went isn't sent again: each channel keeps its own claim.
- **Why:** no text of ours reaches a number outside Ghana. A guest abroad who gave only a phone never got the message, because the jobs saw "no text can go" in their own record and took it as done. With an email they had that, and nothing on the phone.
- **Replaces:** in D349, "one whose email went isn't, as before, #831" and the last "Not here".
- **Fixed, not a setting:** the 10 minutes is the time a crashed send is given everywhere (D148).
- No migration. Nothing changes while WhatsApp is off.
