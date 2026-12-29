## 2026-12-28 — D464: A partner's rating comes only from its products that show theirs; lists show ratings and never sort by them

- **Decision (#774), for Josh to check:**
  - **A partner's rating** is worked out from what its products on sale show already: each one's average as it is shown, counted by how many gave it. "4.7 out of 5, from 23 ratings of what they run." A product rated by forty counts for more than one rated by five.
  - **It never says more about one guest than those pages do.** A product too few have rated (System → Bookings, five by default, never under three) stays out, or taking the others away would give what one guest said. And it isn't added up from the stars themselves: that exact sum, read before and after a rating, would undo the rounding that protects the products' own.
  - **None yet, nothing said:** no "new" and no "not rated", which would read as a warning.
  - **Where:** a partner's page (its own, and each product's), the stays list, the home page's cards, and the planner's ideas, as cards and as a list: a star, the average and how many. The public API has `rating` on experiences and partners (1.7.0). The guests' words stay on the product's page.
  - **No list is sorted by it, and none can be yet.** With a handful of ratings each, one bad evening would sink a partner, a new one would never rise, and a bigger one would always lead. The stays keep their order (what fits the group and dates), and the planner's ideas theirs (the occasion's).
  - **Structured data stays as it is:** a rating only on the product's own page (D96, D334). A partner's page gives search engines none for the partner, since ratings are of a trip or a stay, not of a business.
- **When it changes:** everywhere at once. The ideas, the home page and the public API are kept for ten minutes, so a rating given or left out clears them: a list still saying 4.6 from 5 beside a page saying 4 from 6 would give away the sixth.
- **What this doesn't solve, for Josh to decide (#1202):** someone who looks before and after each trip can often tell what the newest guest gave, on a product's own page, since D334: with fewer than ten ratings the average and the number give the exact sum. A partner knows who came that day. Moving the shown figures only after several new ratings would end it.
- **Why:** #774, left from D334. Guests choose between names in a list, before they open a page.
- **Adds to:** D334, whose "Not in this" named partner pages, lists and the public API.
- **Not here:** the planner's own swap and add sheets, Near you and Saved (#1193); ratings from each person in a group (D334).
- No migration and no new setting: the number needed was one already, and now decides all of these.
