## 2026-12-24 — D295: Company and credit bounds can be raised past today's

- **Decision (#687, D267):** the bounds in System → Bookings, **Companies and credit**, can now go above the numbers as built. The defaults stay what they were, so nothing changes until 82Brands raises one.

  | Setting | Default | The most it can be set to, before → now |
  | --- | --- | --- |
  | A company's allowance and a team trip's budget, up to | GH₵1,000,000 | GH₵1,000,000 → GH₵10,000,000 |
  | A rate card runs at most | 12 months | 12 → 24 months |
  | Credit's longest terms, after the trip | 60 days | 60 → 120 days |
  | A credit limit, up to | GH₵1,000,000 | GH₵1,000,000 → GH₵10,000,000 |

  - **The database's checks are widened, not removed** (migration 0087: `corporate_account_allowance_check`, `corporate_account_credit_check`, `rate_card_dates_check` at 730 days). Every row that passes today's checks passes these, so no data changes and the old code keeps working. It drops each constraint and adds it back in the same transaction, giving up after 5 seconds rather than queueing behind a lock, so it needs Josh's `destructive-migration-approved` label (D173). 120 days and two years are what #656 proposed (credit to 120 days, a card to 730); GH₵10,000,000 is this decision's own, ten times today's, well inside the column's type.
  - **`COMPANY_LIMITS` is those numbers in code**, a fixed guarantee (D193): each field's maximum, and what a record already granted is checked against when something else on it changes. That was `COMPANY_DEFAULTS`, which would have refused a new TIN for a company given more than GH₵1,000,000. The unit test holds the limits to the schema's checks.
  - **A link that pays lasts past the due day.** An invoice's pay link, the one staff copy, and the ones in the booking's email and its receipts ended the retention setting's days (60) after the trip; with 120 days' credit the link in the invoice would have died 60 days before the money was due. They now count from the due day when it is later (`linkDay()`), and the privacy notice says so. Links already sent keep their end, so an invoice emailed before the booking went on credit is emailed again (manual 31).
  - **Raising a bound grants nothing.** Each company's terms are still granted one by one, by a sys-admin with two-step sign-in.
  - **Left as they are:** one price on a rate card and one recorded bank transfer stop at GH₵1,000,000. A debt can now be larger than one transfer may be, so a larger one is refused in words, to record in parts, where the database would have failed the save.
- **Why:** a company that asks for longer credit or a two-year agreement could not be given it without a release.
- **Replaces:** "They can be lowered, not raised" in D273.
