## 2026-12-20 — D271: Partner answer windows are a host rule, with the platform's in System → Bookings

- **Decision (#658, D8, D267):** the time a partner has to answer an ask is a setting each host may set for its own bookings, with a platform default. Each defaults to D8's window:

  | Setting | Default | Bounds |
  | --- | --- | --- |
  | Partners answer from | 07:00 | 05:00 to 12:00 |
  | …until | 20:00 | 16:00 to 23:00 |
  | Time to answer an ask made in the day | 4 hours | 1 to 12 hours |
  | Otherwise, answered by this hour the next morning | 10:00 | 07:00 to 14:00 |

  The next morning's hour must come after the opening hour, and the time to answer must fit between opening and closing (422). Hours are Accra's (GMT all year).
  - **The platform's** is in System → Bookings (`rules.partner-answers`), a sys-admin with two-step sign-in, as D268.
  - **A host's own** is in its Settings → Booking rules (`rules.partner-answers@<organisation id>`, `GET`/`PUT`/`DELETE /api/host/:slug/rules/:group`). The host's members read it; its owner (or a sys-admin) changes it with two-step sign-in, a reason and the version read, audited (`rules.settings_changed`, and `rules.host_settings_cleared` for **Use the platform's**). Admins and members can't: D267 names the owner. A host with none follows the platform's, which follows the defaults. This is the pattern for every host rule (`hostOwned` on a group); #674 moves #657's three host rules onto it.
  - **A host's stored row that fails the check counts as none:** the host follows the platform's, never the bare defaults; its owner can save over it.
  - **Forward only:** an ask's deadline is worked out when the money is in (or the booking goes on credit) and stored on the line (`partner_due_at`), so it keeps the window it was made under.
  - **What guests read:** the booking page says the stop's own time ("By Sat 26 Dec, 14:30"); the terms, an occasion's page and the seeded occasions' questions say the platform's window as the usual one ("by the time your booking page shows: usually within 4 hours between 7am and 8pm, otherwise by 10am the next day"). The terms quote the platform's window, so it is part of the terms version (D270's `termsVersionFor()`); a host's own never changes the terms.
- **Why:** #658, batch 3 under #650; Josh, 19 Dec: every business rule is a setting (D267).
- **Replaces:** `partner.ts`'s fixed `OPEN_HOUR`, `CLOSE_HOUR`, `NEXT_MORNING_HOUR` and inline 4 hours, now the defaults. The terms' and occasion pages' fixed "within 4 hours" become the platform's window, called usual. Not decided here: the partner agreement's unused **Confirm requests within (hours)** (#677).
