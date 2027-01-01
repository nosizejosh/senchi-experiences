## 2027-01-01 — Two looks at an average gave away one guest (#1202)

| What happened | Why | Now | Check |
|---|---|---|---|
| With few ratings, the average and the number before a trip and after it gave the stars its guest gave | D334 held back figures that point to one guest in one look; nobody asked what two looks say. D464's review found it | The figures move only with several ratings, each keeping the stars it counts for until then (D523) | `ratings-check.mjs` looks everywhere a stranger can, before and after one guest, then others changing theirs, then three new ones |
| The first fix counted changed stars towards the move, so one guest could change theirs back and forth until only the next guest's was missing, and read it off | A threshold was counted in events, which one person can make as many of as they like | Only bookings that hadn't counted yet bring a move; changed stars ride along. The fresh review found it | The same check changes one guest's stars three times, and two others' |

A published figure that moves by itself is two figures: try what the difference says, and who can make it move.
