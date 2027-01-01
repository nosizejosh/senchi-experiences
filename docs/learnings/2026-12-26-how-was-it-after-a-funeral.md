## 2026-12-26 — How was it? after a funeral (#885, #893)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| A family would have been thanked for travelling and asked how it was the day after a funeral, by WhatsApp and on their booking page | A new message to every guest was written with a day out in mind; `isQuiet()` was only known to the pages' looks | Both leave quiet occasions out (D372). A new message or card for every booking says what it does on a funeral weekend | `whatsapp-check.mjs` and `ratings-check.mjs` each have a funeral booking |
| The booking page still told that family "Hope you loved it" and offered the next trip, and "Have a wonderful time" on the day (#903) | #885 fixed the one card and the message it was about; the page's other words for after a trip are in two other files | All of them are in `AFTER`, lively and quiet, and both files read it | `booking-check.mjs` reads a funeral's page on its day, the day after and later for any cheerful line, beside a day out's that has them |
| `docs/code/58-whatsapp.md` held its second half twice and nothing failed | A merge added a second copy after the last line; the test looked for each template's row and found the first | One copy | `messages.test.ts` fails on a second row for a template, or a section named twice |
