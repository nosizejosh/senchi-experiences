## 2026-12-20 — D270: Booking holds, quotes and how far ahead are settings in System → Bookings

- **Decision (#657, D267):** the numbers every booking runs on are settings in **System → Bookings** (`rules.booking`, D268's pattern), each defaulting to the number the code had:

  | Setting | Default | Bounds |
  | --- | --- | --- |
  | Places held while the guest pays | 15 minutes | 10 to 30 minutes |
  | Bookings waiting to be paid per phone or email, on one stop (D230) | 3 | 1 to 10 |
  | Groups larger than this ask for a quote (D5, D81) | 10 | 2 to 100 |
  | How far ahead people can book (D39) | 548 days | 30 to 730 days |
  | How far ahead departures are made (#34) | 120 days | 30 to 730 days |
  | How far ahead an experience page lists closed dates (#179) | 90 days | 14 to 365 days |
  | A quote request shows as late after | 24 hours | 1 to 168 hours |
  | Balances show on Today this long before they fall due | 7 days | 1 to 30 days |

  - **Departures and closed dates never further ahead than people can book:** the save is refused (422) when either passes the booking horizon. #657 asked for the reverse ("booking horizon must never pass the slots made ahead"), but today's numbers are 548 and 120 and a booking past the made departures makes its own (`lockSlots()`), so the horizon is the outer limit and the other two sit inside it.
  - **Never longer than a checkout link is reused:** a link is reused for 30 minutes (`CHECKOUT_REUSE_MINUTES`, a fixed guarantee in 55 §3: one charge is never opened twice). A hold over 30 minutes would let a guest open a second checkout for places still held, so 30 is the hold's top; docs/code/55 had said 60.
  - **Forward only:** a booking keeps the hold it was given (`hold_expires_at`) and the status it was made with; new holds, caps, group sizes and dates follow the setting within 15 seconds. Today's red and coming-due lists are a view, so they follow it at once.
  - **What guests and agents read says the setting:** the booking terms, the Book sheet, the date pickers (`GET /api/booking-rules`, read with the page on the server), the API description (`openapi.json`, cached 5 minutes instead of an hour) and the MCP tools and instructions. The refusals say the horizon in months ("Plans open up to 12 months ahead.").
  - **Public copies go at once:** a save clears the public pages' and API's caches (`clearPublicCaches()`), which list closed dates `listDays` ahead.
  - **The terms' version follows the hold time:** the terms quote it, so a guest's agreement must name the number they read (D133). The version is `BOOKING_TERMS_VERSION` while the quoted settings are at their defaults, and that version with an 8-character fingerprint of their values otherwise (`termsVersionFor()`, at most 34 characters). Submit, pay and a gift-card payment check the version under the settings now; a page opened before a change is asked to read the terms again (409, as after a release). An agent's booking is agreed by the person later, on its page: if the hold time changed in between, they agree to the terms as they then read, while the booking keeps the hold it was given (at most the hold itself apart). This extends D133, which kept configuration out of a version: a setting the terms quote is part of the words.
  - **Owner:** the platform (System). The group size and Today's two windows are host rules (`docs/code/55`); they keep this platform default until hosts set their own (#674). *Since D295 they are a host rule group of their own.*
  - **Where a visit came from (30 days):** already the affiliates' link window, a setting since D171 (System → Gift cards and codes); `CAME_FROM_DAYS` is only its first value. Its row moves to settings with no new setting.
- **Why:** Josh, 19 Dec: every business rule is a setting (D267); #657 is batch 2 under #650.
- **Replaces:** the code's `HOLD_MINUTES`, `LIVE_HOLDS_PER_CONTACT`, `QUOTE_ABOVE_GUESTS`, `SLOT_DAYS`, `QUOTE_LATE_HOURS`, `BALANCE_AHEAD_DAYS`, the five inline 548-day limits and the two inline 90-day listings, which are now the defaults. D133's "configuration values are not part of a version" for the settings the terms quote.
