## 2026-12-26 — D380: Changing a company's agreed prices asks for two-step sign-in and a reason

- **Decision (#779):** a rate card's prices follow D326, as a product's own price does. A save that changes them needs two-step sign-in, a reason (3 to 300 characters) and the version of the card read (409 if somebody saved since).
  - **What counts:** a price, a product added or taken off, the card's first or last day, and a new card. A new card asks too, unlike a draft product's first price: its prices reach the company's people through their booking link at once.
  - **What doesn't:** the card's note. It saves as before, though never from an old page, which would put the old prices back.
  - **Who:** the host's owners and admins and sys-admins, as before (D223).
  - **Order:** a card that can't be saved anyway (below what it costs us, overlapping, too long) says so first.
  - **Where it shows:** **Price history** under the rate cards on the company's page: when, who, why, which card by its days, and each part before and after with its unit, the newest 30. Everyone in the host reads it, as they do the prices. The audit log has the reason and the changes too.
  - **Kept in `setting_change`** under `company.prices@<company>`, as a product's price is (D326), written in the transaction that writes the card. No new table.
  - **Applied forward:** a quote already sent keeps its prices (D223).
- **Not here:** making or ending a company's booking link (D256) changes no price, so it asks for neither. A draft product's unit can still change under a card with no reason (#920).
- **Why:** an agreed price decides what a company's people pay, and a signed-in browser left open could change it with no trace of why.
- **Replaces:** D326's "Not here: a company's agreed prices". Cards saved before this have no history; it starts with the next change.
