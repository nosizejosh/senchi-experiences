# Senchi test plan: ratings

Where guests' ratings show beyond the product's own page (#774, D464): the stays list, the planner's ideas, a partner's page and the public API. Giving a rating and reading the words are in the guest booking plan, section L. Expected results were worked out by running `scripts/ratings-check.mjs` against the production build (28 Dec 2026). Report failures by number (A2).

## 0. Test data

### 0. A walk three guests have rated · 5 min · sysadmin
**Steps:** Do the guest booking plan's L1 to L7 first: **Guided gorge walk** then has 4.3 from 3 ratings, with **Ratings a product needs before guests see them** at 3. "Its partner" below is the partner named on the walk's page.

## A. Where a rating shows

### A1. The planner's ideas · 3 min · guest
**Steps:** Open `/plan/lake-day-out/ideas`. Skip until the walk is on top, then tap **Tell me more**. Then show the ideas as a list.

**Expected:** Beside the partner's name: a yellow star, "4.3 (3)", on the card's front, its back and in the list. An idea nobody has rated has no star and no words about it. On the home page, under **Near you**, the walk's card has the star too.

### A2. The partner's page · 3 min · guest
**Steps:** On the walk's page tap the partner's name.

**Expected:** Under its name: "4.3 out of 5, from 3 ratings of what they run. Only someone who booked it and went can rate it." The walk's line has the star and "4.3 (3)"; products too few have rated have none, and don't count in the partner's.

### A3. A stay · 15 min · sysadmin
**Steps:** Book F2 three times, for the next three nights, one night each, and pay with the test card. The day after the third, rate them 5, 5 and 4. Open the home page's **Stays** for the weekend after.

**Expected:** F2's card has the star and "4.7 (3)" beside who runs it. The stays are in the same order as before.

### A4. Too few again · 3 min · sysadmin
**Steps:** System → Bookings → **Ratings from guests**: set the number needed to 4. Open the ideas and the partner's page.

**Expected:** No stars on either, at once. Set it back to 3 and they return.

### A5. The public API · 2 min · guest
**Steps:** Open `/api/v1/experiences/test-gorge-walk`, then `/api/v1/openapi.json`.

**Expected:** `"rating":{"average":4.3,"count":3}` and no guest's words. The version in `/api/v1/openapi.json` is 1.7.0 or later.

### A6. With a screen reader · 3 min · guest
**Steps:** On the partner's page, read the walk's line.

**Expected:** "4.3 out of 5, from 3 guests who went", once.
