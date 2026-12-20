## 2026-12-20 — D271: Reminder and alert timings are settings in System → Reminders

- **Decision (#660, D267):** the timings of reminders and alerts, and what the trip on the day counts as late, near and over, are settings in **System → Reminders**. Each defaults to the value it was built with, on D268's pattern (`rules.<group>`, `GET`/`PUT /api/admin/rules/:group`, two-step sign-in, a reason, the version read, history and audit):

  | Group | Setting | Default (as built) | Bounds |
  | --- | --- | --- | --- |
  | `reminders` | Push reminders: days before the trip and a balance's day | 2 days (D149) | 1 to 7 days |
  | | …from, and until before (Ghana time, on the hour) | 08:00 and 20:00 | 06:00 to 10:00; 18:00 to 22:00 |
  | | A split payer's last reminder, before the deadline | 3 hours (D218) | 1 to 12 hours |
  | | …at least this long after their first | 60 minutes | 15 to 180 minutes |
  | | An organiser's Remind, once per payer in | 6 hours | 1 to 24 hours |
  | | A partner's check counts as running out (the host is emailed) | 30 days (D167, D189) | 7 to 90 days |
  | | A check that ran out is still emailed up to | 3 days late | 1 to 7 days |
  | | An occasion's missing bundle item emailed again after | 3 days (D265) | 1 to 14 days |
  | `live_day` | A pick-up shows as late after | 15 minutes (D205) | 5 to 60 minutes |
  | | A phone this close to the meeting place has arrived | 300 metres (D206) | 100 to 2,000 metres, in 50s |
  | | The day ends this long after the last stop starts | 3 hours (D204) | 1 to 12 hours |

  - **From the next run, nothing snapshotted.** These time messages and screens; nobody agreed to them, so a booking keeps nothing. A reminder already sent stays sent (each is keyed once per booking, round or check, as before); a longer "days ahead" or "running out" can send one that a shorter value had not reached yet, never a second of the same. A guest page open on the day follows a change the next time it asks the server (the live view sends `timings`).
  - **The words follow the setting.** The split reminder's "3 hours left", the organiser's "in the last 6 hours", the group page's line about reminders, the booking page's "two days before your trip" and the bundle email's "3 days after" and the check email's "30 days before" read the values; the server sends them with the page (`reminderDays` on the booking, `reminders` on the group's booking, `timings` on the live view), so guest pages stay within the speed bars (D52).
  - **The privacy notice** no longer names the push reminder's days ("shortly before your trip"), so changing them doesn't change the notice (privacy-2026-12-20-bd89ca94). What the notice says about keeping data is #664's.
  - **Owner:** the platform. A pick-up's late and the meeting place's near are host rules in docs/code/55: a host chooses them for its own trips once the host's Settings has the group (#650); until then System's values are every host's. The day's end stays the platform's.
  - **The 60 minutes** are measured from the payer's first reminder, as the constant always was; #660 and the old row in docs/code/55 called it "after the trip starts".
  - **A message limit is now a setting** (docs/code/35, Messages): an organiser can remind one payer at most once an hour at the lowest, not once in six; the bound keeps it a limit, and `reminderRules.ts` is a Messages path in the one-way-door labels.
  - **Not here:** the balance reminders a week and a day before (D192) stay as built; a split round refused by its provider is tried again for 6 hours, and a stuck send after 10 minutes (technical, docs/code/55 section 5); a driver sees the guest's contact 2 hours either side of the pick-up (a fixed guarantee, D205).
- **Settings, generally (D268's pattern):** a number can be a time of day (`unit: 'time'`, minutes after midnight, shown as "08:00" and picked from a list) or metres, and a field can have a `step` the server checks.
- **Why:** Josh, 19 Dec: "any business rule should be configurable with sensible defaults" (D267). These were written in as constants when each feature was built.
- **Replaces:** the constants `REMIND_DAYS_AHEAD`, `REMIND_HOURS` (D149), `LAST_HOURS`, `LAST_AFTER_START_MINUTES`, `NUDGE_GAP_HOURS` (D218), `CHECK_WARN_DAYS` (D167), `DAY_CATCH_UP_DAYS` (D189), `THEME_BUNDLE_AGAIN_DAYS` (D265), `LATE_MS`, `NEAR_METRES` and the live day's 3 hours (D204 to D206), which are now the defaults.
