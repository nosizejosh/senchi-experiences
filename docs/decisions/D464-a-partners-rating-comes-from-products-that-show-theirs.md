## 2026-12-28 — D464: A partner's rating comes only from its products that show theirs; lists show ratings and never sort by them

- **Decision (#774), for Josh to check:**
  - **A partner's rating** is every rating of its products on sale that show their own, each guest's stars counting once for each product: "4.7 out of 5, from 23 ratings of what they run". It is not an average of averages, so a product rated by forty counts for more than one rated by five.
  - **A product that too few have rated stays out of it** (System → Bookings, five by default, never under three). With it in, anyone could take the products that show a rating away from the partner's total and read what one guest gave.
  - **None yet, nothing said:** no "new" and no "not rated", which would read as a warning.
  - **Where:** a partner's page (its own, and each product's), the stays list, and the planner's ideas, as cards and as a list: a star, the average and how many. The public API has `rating` on experiences and partners (1.7.0). The guests' words stay on the product's page.
  - **No list is sorted by it, and none can be yet.** With a handful of ratings each, one bad evening would sink a partner, a new one would never rise, and a bigger one would always lead. The stays keep their order (what fits the group and dates), and the planner's ideas theirs (the occasion's).
  - **Structured data stays as it is:** a rating only on the product's own page (D96, D334). A partner's page gives search engines none for the partner, since ratings are of a trip or a stay, not of a business.
- **When it changes:** a product's page and a partner's page are up to date at once. The stays list too. The ideas and the public API are kept for ten minutes, and are cleared at once when 82Brands leaves a rating out or the number needed changes.
- **Why:** #774, left from D334. Guests choose between names in a list, before they open a page.
- **Adds to:** D334, whose "Not in this" named partner pages, lists and the public API.
- **Not here:** the planner's own swap and add sheets, Near you and Saved (#1193); ratings from each person in a group (D334).
- No migration and no new setting: the number needed was one already, and now decides all of these.
