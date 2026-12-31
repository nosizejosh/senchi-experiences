## 2026-12-31 — D494: R12 also says what share of a trip's people went on to plan their own

- **Decision (#1100):** R12's measure (`group_loop_6m`, built with #1087) gets a second part, `people`: of the people on the last six months' paid shared plans who had never planned one, how many then started a plan of their own, counted from the day the trip was first paid. The control room shows it under the rule, watched, with no limit.
- **The rule itself doesn't change.** Its number is still new organisers for every ten group trips, against 3. The issue asks for the measure as if it weren't there; it was, on the control room too.
- **Why both:** the first falls when trips get smaller, with nobody behaving any differently. The share says whether people who go want to organise.
- **What it can't see:** a plan's people are forgotten 60 days after the trip (D160, D431), so someone who starts a plan in month four isn't counted. It is really about the first two months. Counting all six would mean keeping a keyed hash of each number for six months, which the privacy notice would have to say: Josh's to decide.
- **Builds on:** D430, D431, D446.
