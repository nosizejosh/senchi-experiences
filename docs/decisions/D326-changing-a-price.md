## 2026-12-24 — D326: Changing a product's price asks for two-step sign-in and a reason

- **Decision (#710, D267):** a save that changes a product's price needs two-step sign-in, a reason (3 to 300 characters) and the version read (409 if somebody saved since). It is kept in the product's **Price history** and in the audit log, each part before and after.
  - **What counts:** the partner's net rate or public price, the markup, what it is priced by, a stay's weekend and peak rates and the nights and dates they are for, and what guests pay as a result.
  - **What doesn't:** everything else on the page (words, photos, notice hours, checks, taking it off sale) saves as before. So does a draft's **first** price, which no guest has seen.
  - **Every way in:** the product's page, and taking on a partner's change that has a new price (D292). Taking one on also needs the guest price the host read: if its own markup or Paystack's fee moved meanwhile, it is asked to read it again (409). A new listing taken on is a first price.
  - **Who:** the host's owners and admins and sys-admins, as before. D267 names the owner for a host's rules, but a price is daily catalogue work and admins already publish products.
  - **Not here:** a company's agreed prices (rate cards, D223) and company links. They are another record with its own page, and still save with the owner's or admin's role and an audit row (#779).
  - **Applied forward:** new quotes and bookings follow it. A booking keeps its own copy of the price and of what the partner is owed (D35, D313).
  - **Two saves at once:** the version is looked at again under a lock when the product is written, so the second is told, whatever it changed.
- **Why:** a price is a business rule like the ones D267 guards, and it was the last that a signed-in browser left open could change with no trace of why.
- **Replaces:** nothing decided. Settles #710's question of which fields ask.
