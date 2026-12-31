## 2026-12-25 — D353: What a weekend is comes from settings, not a Saturday in code

- **Decision (Josh, 25 Dec 2026, #827, under D267):** System → Bookings has three settings:
  - **The nights a weekend is** (Friday and Saturday; or Saturday, Thursday to Saturday, Friday to Sunday, Saturday and Sunday), for This weekend and Next weekend on the Stays door.
  - **The nights a midweek escape is** (Tuesday and Wednesday; three others). Never a weekend night: the save is refused.
  - **Weekends "Cheapest weekend" compares** (6; 2 to 12).
  - **A stay's own page goes by that stay's weekend nights,** set by its host beside its rates (D313), so the words and the price agree; a stay with one price follows the platform's.
  - A weekend already under way offers the nights it has left, and Next weekend is the one after.
- **Why:** the Stays door is every host's, so one platform choice; a stay's page is one host's. "This weekend" meant one Saturday night, and a host with a Thursday weekend rate had its weekend sold short.
- **No migration:** they are keys of `rules.booking`; a saved group without them takes the defaults. Migration 0117 was not used.
- **Replaces:** `arrivalFor()`'s Saturday and Tuesday.
