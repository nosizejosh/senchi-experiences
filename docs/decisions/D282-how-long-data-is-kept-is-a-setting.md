## 2026-12-24 — D282: How long guests' and testers' data is kept is a setting, forward only both ways, and the privacy notice says it

- **Decision (#664, D267, batch 9, the last of #650):** the periods are settings in **System → Guests and data** (`rules.retention`, D268's pattern), each defaulting to how it was built:

  | Setting | Default | Bounds |
  | --- | --- | --- |
  | Guests' names, phones and emails, after their last trip or sign-up; a gift card's contacts, after its use-by date (D134, #62) | 24 months | 12 to 36 months |
  | A group's album, after the trip (D210) | 13 months | 13 to 24 months |
  | A shared plan's names, numbers and comments, after the trip (D160) | 60 days | 30 to 180 days |
  | A booking's link and trip card work after the trip (T4, D66) | 60 days | 30 to 180 days |
  | A booking's link works for at least | 14 days | 7 to 60 days |
  | The AI helper's conversations, after the last message (D239, D251) | 30 days | 7 to 60 days |
  | A tester's screenshot not sent with a report (D65) | 2 days | 1 to 14 days |
  | A tester's screenshots, after the report is reviewed (D65) | 60 days | 30 to 180 days |

  - **The bounds are proposals for Josh, the accountant and the lawyer (#107) to confirm.** Act 843 (section 24) sets no number: personal data may not be kept longer than its purpose needs, unless a law, a contract or consent asks for longer. So no lower bound here is the law's; each is what the site itself needs. Albums stay at least 13 months, or the first anniversary's note (D211) would find nothing. Plans and links stay 30 days for refunds and photos after a trip. Guests stay 12 months, so a yearly guest is still known. The upper bounds keep any period from becoming "for ever". Accounts aren't touched by any of this: bookings and payments stay without the guest's details (D134).
  - **Forward only, both ways.** What was given before a change keeps the period it was given under. A shorter one never deletes early what someone was promised (an album, a link); a longer one never keeps old data past what the notice said. A guest goes only once everything of theirs is past its own months. Counted from when the booking or share was made, the sign-up agreed to, the plan shared, the conversation begun, the card bought or the screenshot sent.
  - **From the settings' own history, not a copy on each record.** `rulesEras()` reads the changes in `setting_change`, and `eraAt()` finds the periods in force when something was made. D268's snapshot would need a column on seven tables and every place that writes them to fill it; the history already holds the answer and is never edited. The clear-out jobs read it fresh each run.
  - **A booking's link** carries its own end, set when it is made, so one already sent never changes; a link sent later follows the setting then. The trip card's is worked out when it's opened, from when the booking was made.
  - **The privacy notice reads the periods** (`GET /api/privacy-periods`), and now also says how long a booking's link works, that a changed period leaves earlier data on its old one, and which version it is. The version is `PRIVACY_VERSION` at the defaults and that with an 8-character fingerprint of the quoted periods otherwise (`privacyVersion()`, as D270 does for the terms), so saving a new period publishes a new version. A sign-up keeps the version its page showed (D133, D174). Testers' screenshots aren't in the notice, so they don't change its version.
  - **Who:** the platform. A sys-admin with two-step sign-in, a reason and the version read, audited; the review says it's a new notice and that what goes can't be brought back.
- **Not a setting:** Ask Help's 30 days stay fixed (D269): staff's own questions, not guests' data. Partners' 30 days for guests' details are each partner's agreement (`partnership.guest_data_days`).
- **Why:** D267; the notice quotes each number, so a setting the notice didn't follow would make it untrue.
- **Replaces:** `GUEST_RETENTION_MONTHS`, `MEMORY_RETENTION_MONTHS`, `FORGET_AFTER_DAYS`, `CONCIERGE_LIMITS.keepDays` and the inline 60, 14, 2 and 60 days, now the defaults. D134's and D210's "a different period is a pull request". D133's "configuration values are not part of a version" for the periods the notice quotes. No schema change.
