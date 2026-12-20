## 2026-12-20 — D273: The bounds of companies and credit are settings

- **Decision (#663, D267):** the bounds of what a company and a team trip can be given move from code to one group, **Companies and credit**, in System → Bookings (`rules.companies`), each defaulting to how it was built:

  | Setting | Default | Bounds |
  | --- | --- | --- |
  | A company's team allowance and a team trip's budget, from … up to (D253: one pair for both) | GH₵1 to GH₵1,000,000 | from GH₵1 to GH₵1,000; up to GH₵1,000 to GH₵1,000,000 |
  | A rate card runs at most (D223) | 12 months | 1 to 12 months |
  | Credit's longest terms, after the trip (D254) | 60 days | 7 to 60 days |
  | A credit limit, from … up to (D254) | GH₵1 to GH₵1,000,000 | from GH₵1 to GH₵10,000; up to GH₵1,000 to GH₵1,000,000 |

  - **They can be lowered, not raised.** The database's own checks hold today's numbers (`corporate_account_allowance_check`, `corporate_account_credit_check`, `rate_card_dates_check`: 365 days at most), as fixed guarantees. #656's row proposed a card of 30 to 730 days and credit up to 120 days; a setting past the checks would make every save fail with a database error, and widening them means dropping and re-adding constraints, a labelled destructive migration (D173). That is #687, for when a company asks for more. The unit test reads the checks' numbers from the schema and holds every field inside them.
  - **A card's length is in months, not days.** "A year at most" was a calendar year less a day (366 days only across a 29 February), which a count of days can't say. `lastCardDay(from, months)` runs to the day before the same date `months` on; a first day with no twin that month runs to the month's last day (29 February → 28 February, as before). 12 months gives exactly today's last days.
  - **Applied forward only, to new amounts and dates.** `accountProblems()`, `cardProblems()`, `creditProblems()` and `checkBudget()` take the bounds; the server reads them for a new company or a changed allowance, a card's new dates, new credit terms, a team budget's new amount, and a company link with no card (it runs as long as a card may). What was granted is kept through other changes, checked only against the database's limits (the defaults): a company's TIN or address changes with its allowance as it is, a card's prices or note with its dates as they are (the page doesn't flag them either), an organiser saves the budget again unchanged. Linking a trip to a company copies the company's allowance as granted, so the trip's budget may sit outside new bounds; it is kept like any other.
  - **The company page reads them** (`GET /api/host/:slug/companies/:id` returns `bounds`): the allowance, credit days and limit hints, the credit days filled in (30, or the most if lower), the card's last day filled in and its "at most" error and words.
  - **The review says what follows** (`appliesTo`, a new optional field of a rules group, shown under the review's title and in the saved message; other groups keep "New bookings and asks follow them").
  - **Refusals say cedis** as the other settings do ("GH₵1 to GH₵1,000,000"), so the budget's words change from "1 cedi to 1,000,000 cedis".
- **Why:** #663, batch 5 under #650 (D267).
- **Replaces:** `ALLOWANCE_MIN_PESEWAS`, `ALLOWANCE_MAX_PESEWAS`, `CARD_MAX_DAYS` (`corporate.ts`), `BUDGET_MAX_PESEWAS` and the inline GH₵1 (`groupMoney.ts`), `CREDIT_DAYS_MAX`, `CREDIT_LIMIT_MIN`, `CREDIT_LIMIT_MAX` (`credit.ts`), and the company page's fixed "1 to 60" and "A year at most". `docs/code/55-business-rules.md` moves their rows to section 1.
