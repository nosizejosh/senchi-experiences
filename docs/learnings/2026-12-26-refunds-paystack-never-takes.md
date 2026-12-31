## 2026-12-26 — Refunds Paystack never takes (#981)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| A refund under GH₵1 failed at Paystack every time, and stayed owed for ever | Nobody knew its minimum, and the stand-in Paystack took any amount | Rounded up to GH₵1, with what was added kept apart (D390); the stand-in refuses it in Paystack's own words | Josh's run of the test guide against Paystack's test mode |
| A PowerShell block pasted line by line ran as one broken line | The paste lost its line breaks, and `Read-Host` would have taken the next line as its answer | One line, with `;` between the steps, run in PowerShell before it is given to Josh | Josh |
| The production build didn't start ("Cannot access 'BookingError' before initialization") while every unit test passed | A new class in `refundPayment.ts` extended one from `submitBooking.ts`, and the two files import each other | No `extends` across them; the error is marked instead | Starting the production build locally; CI's smoke test starts it too |
| The in-stay check said the guest's phone was in the host's list and the audit rows, once in CI | It looked for the last four digits anywhere, and about one random id in 5,000 has them | It skips ids, and prints what is around a match, so a real one names itself | CI on #986 |
