## 2026-12-31 — R15 counted only quotes to companies already won (#1275)

| What happened | Why | Now |
|---|---|---|
| Quotes out to companies still being won counted as none, so R15 could stay red | The measure read `corporate_account_id`, which a lead gets only when it is won. `measures-check.mjs` had a quote to a Company and none to a lead | `companyQuotes()` reads the pipeline too, for the figure and the list behind it; the check has one of each kind of lead |
