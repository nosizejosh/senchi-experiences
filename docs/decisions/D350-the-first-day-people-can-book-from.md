## 2026-12-25 — D350: The first day people can book from is a setting, today by default

**Decision.** How soon a stay or a day out can start is a setting in System → Bookings, "The first day people can book from": 0 is today, up to 14 days. Its default is today (0). Before this the guest pages had tomorrow written into them ("the earliest arrival is tomorrow, partners need notice") while the server accepted today; Josh could not pick 25 December on 25 December (#858).

**Why.** A business rule in code (D267). Partners' notice is already a product's own setting (notice hours hide the departures a partner cannot make), so a blanket day's floor protected no one and turned same-day guests away. The host or a sys-admin who wants a day's notice sets 1.

**What follows.** The Stays door, a stay's booking box and the planner's When tiles read the setting from the booking words (`earliestDays`) and offer no earlier day; their error line says the day ("Pick a day from today"). `arrivalFor()` takes the earliest day; "This weekend" on a Saturday is that Saturday when bookings start today. The server refuses an earlier day too (stays, suggestions, plans, availability, moving a booking: "Bookings start from tomorrow."), and the public API's and the MCP tools' descriptions say the day, so an agent reads the same rule a guest does.

**Replaces.** The tomorrow floor in `stayDates.ts`, `StaysHome.vue`, `StayBooking.vue` and `whenTiles()` (#167, #657).

**Fixed with it.** On the Stays door the date field already held the weekend's Saturday, so choosing that same day in the phone's calendar fired no change and the chip stayed "Pick a date" (#858, Josh's 25 Dec test). The field is empty until a day is picked, so every choice registers.
