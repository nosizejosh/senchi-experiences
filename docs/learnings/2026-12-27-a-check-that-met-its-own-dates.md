## 2026-12-27 — A check that met its own dates (#1050)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| The partner days check failed on a button's colour, on some runs only, in pull requests that touch nothing near it | It closed "today + 41 days", which on a Sunday, Monday or Tuesday was a date it had already had the host close. The page said "Already closed."; the check read the host's row as its own, and axe measured the button still under the pointer | Every date counts from the same Saturday, and the row must be the partner's | Reading the page's answers in a local run; on a date that is taken, the check now fails at the close |
