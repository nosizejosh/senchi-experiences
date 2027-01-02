## 2027-01-02 — A desk was still on after its switch was deleted (#1446)

| What happened | Why | Fix | Check |
|---|---|---|---|
| The week's field reports failed on a release, with code that had passed an hour before: a desk that should have been off answered | The check before it leaves the Supply desk on and deletes the setting's row. The server remembers a setting for some seconds, so a check that starts at once still finds the desk on | `deskOff()` in `scripts/lib/money-test.mjs` waits until the desk reads as off; the four checks that start with a desk off call it | `check-lists.test.ts` fails a check that expects the Supply desk off without it. To see such a gap, run the two checks back to back: the old one fails each time |
