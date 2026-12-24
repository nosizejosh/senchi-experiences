## 2026-12-24 — D281: A product already on sale can be saved with a blocker it already had

- **Decision (#618):** publishing still needs every check. Once a product is on sale, a save is refused only for what the save itself breaks: a check that passed before and wouldn't now, or a new rate (net rate, price or markup) still marked as an estimate. A blocker that was already there doesn't stop other edits (`saveBlockers()` in `productRules.ts`).
  - **Not loosened:** a draft or a product taken off sale needs every check to go on sale. A partner's licences and checks (D167) are looked at on every save, as before, and one that has run out still refuses it. The database's own rule (`product_publish_check`) stands.
- **Why:** the seed publishes Senchi's own test flats with their rates marked as estimates, which they are (the brief's, no contractor or partner quote behind F1 and F4), so any edit, even a photo, was refused. The other choice, seeding them with the estimate off, would show an estimate as a confirmed rate, wouldn't reach flats already seeded on staging, and would leave the same trap for a real product whose partnership is paused while it is on sale.
- **Replaces:** nothing decided; #28 checked every rule on every save of a published product.
- A fixed guarantee about what may be on sale (D193), so it is code, not a setting (D267).
