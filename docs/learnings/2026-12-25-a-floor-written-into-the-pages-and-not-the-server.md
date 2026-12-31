## 2026-12-25 — A floor written into the pages and not the server (#858)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| On 25 Dec the Stays door's calendar would not let Josh pick 25 Dec, while the server accepted it | "Tomorrow, partners need notice" was written into `stayDates.ts`, `StaysHome.vue`, `StayBooking.vue` and `whenTiles()`, and nowhere on the server; partners' notice is each product's own notice hours, so the day's floor protected no one | The first day people can book from is a setting (D350), read by the pages and enforced by the five server floors; `flow-check` asserts the field's `min` and today's cell | Josh on his phone. `flow-check`'s old line only checked that some day was greyed out, which passes with any floor: a check must name the day |
| Picking the 26th, the day the door already showed, left the chip at "Pick a date" | The date field held the weekend's Saturday, so choosing it fired no change event | The field is empty until a day is picked | Josh; `flow-check` now asserts the field is empty before a pick |
