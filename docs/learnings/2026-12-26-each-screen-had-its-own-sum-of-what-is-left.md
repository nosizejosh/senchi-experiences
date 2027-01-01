## 2026-12-26 — Each screen had its own sum of what is left (#918, #925, #997, #998)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| After a goodwill refund the page, Today, texts and receipts asked for money checkout wouldn't take, and a second payment was kept | Nine places worked out "left" themselves, most from payments net of refunds; only checkout knew which refunds are owed again | One sum, `whatIsLeft()`; a view gives `leftPesewas`, and nothing subtracts `netPesewas` from a total | `refund-lost-check.mjs` compares every place with checkout after a goodwill |
| Money going back covered a new order on credit | It had been promised, not sent, and only sent refunds were taken off | What is owed back has left from the moment it is owed (`changesUnsent()`) | `credit-check.mjs` |
| Cancelling kept GH₵50 of a refused order's GH₵200 | All payments were one sum against the terms, though the order's money was never the trip's | Owed back already is set aside first, by payment (D392) | `cancel-check.mjs` (#924) |
| A group moved to a dearer day owed money nobody was asked for | The total changed and the shares didn't: two records of the same amount, saved in two places | `sharesAfterMove()` in the same save (D393) | `split-check.mjs` (#965) |
