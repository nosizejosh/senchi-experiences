## 2026-12-26 — Kept apart by the wrong thing (#982)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| Someone kept off People around could come back by booking with their email alone, or by asking to be forgotten | One person was known by "phone, else email", read from the booking each time. Good enough to count people, not to keep somebody away | A ban or a block keeps keyed hashes of both, on its own row (`keysOf()`), as WhatsApp's STOP does | Both fresh reviews; now `around-check.mjs` |
| One guest could keep another hidden for ever by reporting again each time an admin let them back | Only a waiting report was unique | One more after theirs came to nothing is read, and hides nobody (`hides`) | The fresh review; now `around-check.mjs` |
| `.around-page`, with a signed link in it, was in the repository though `.gitignore` names it | A file already tracked isn't ignored | Taken out of the repository | The fresh review |
