## 2027-01-01 — Two things on one payout, and each total left the other out (#1407)

| What happened | Why | Now |
|---|---|---|
| A scout could be chosen as the one paid for a spotter's tips. Both went on one owed payout, whose amount was whichever was added up last, so part of it was never paid. Found by a review of #1374, before rewards in cash were ever on | Each kind adds up a payout by its own list of what can be on one. Scouts' pay (#1107) and tips (#1110) were built side by side, and neither list has the other | A scout's row can't be chosen, by the page or by a request (`canBePaid`, `tips-check`) |

Before something new goes on a payout, search for every place that adds one up (`set amount_pesewas = (select`), and try it with the same payee on both.
