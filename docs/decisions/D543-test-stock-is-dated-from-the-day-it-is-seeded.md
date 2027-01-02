## 2027-01-01 — D543: Where the checks run, the test stock is dated from the day it is seeded

- **Decision (Josh, #1014):** a database seeded with `NODE_ENV=test` has the test stock until 90 days from that day, in place of the date in the seed files. So the checks always have it. The rule is `stockOn()` in `scripts/lib/test-stock.mjs`, the one place `scripts/seed-catalogue.mjs` asks.
  - **Everywhere else the files' dates stand:** 8 February 2027 (`stockUntil`, in `test-stays.json` and `stock-photos.json`) and 1 January 2028 for Senchi's own units (`hostUnitsUntil`). In practice that is staging: `migrate.yml` never sets `NODE_ENV`. What staging has by then stays; the seed stops adding it.
  - **Production loads none of it,** whatever the day or `NODE_ENV` (`NUXT_SITE_ENV`, D132).
  - **Who seeds as a test:** the smoke test, the concierge's model test, and a local database made as the `verify` skill says. Seed one by hand without it after 8 February and the checks below fail.
  - **The seed files stay after go-live,** since the checks read them. #50 takes the stock off the site, not out of the repository.
- **Why:** CI seeds an empty database every time. From 8 February, three weeks before launch, it would have had no test lodge, pick-up, walk or in-stay menu, and no stock photos. Two blocks of the smoke test asked the date first, so they would have stopped testing and still passed; they no longer ask.
- **The checks that depend on it:**

  | What they need | Checks |
  | --- | --- |
  | The walk and its guide (`test-gorge-walk`) | `trail-check`, `trail-flow-check`, `hunt-check`, `around-check`, `organiser-check`, `flow-check`, `axe-check`, `guest-scripts`; the smoke test's product pages |
  | The airport pick-up and drop-off (`test-kotoka-…`) | `pickup-check`, `flights-check`, `ride-vehicles-check`, `trip-companion-check` (any published pick-up), `flow-check`, `axe-check`, `guest-scripts`, Lighthouse |
  | The lodges (`test-weekend-cabin` and the other three) | `booking-check`, `come-back-check`, `pickup-check`, `flow-check`; the smoke test's stays and minimum nights |
  | Stock photos | `flow-check` (the hero); the smoke test's second seeding, which counts them |
  | Anything published that isn't a stay | `content-queue-check`, `control-room-check`, `atlas-check`, `axe-check`, `guide-page-fixture`; the smoke test's public API |
  | Senchi's units (`senchi-f1` to `f5b`), from 2028 | some twenty, `booking-check` and `payment-check` among them |

- **Not done:** #1014 first proposed that each check make its own products and remove them (#625, #914). That is a dozen rewrites for the same answer. A new check still does best to make its own.
- **Replaces:** nothing. **Adds to:** #193, #203 and D313, which gave the dates.
- **Migration:** none.
