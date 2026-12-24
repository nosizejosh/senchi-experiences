## 2026-12-24 — D291: Through a company's booking link, the planner's lists show the company's prices, not only the total

- **Decision (#641):** on a phone that keeps a company's booking link (D256), the planner's swap and add lists, the stays that fit and the Keep or skip cards show the rate card's price for each stop on it, marked "(your company's price)". Other stops keep the usual price with no mark.
  - **One rule for a price.** The lists use the card in force on the plan's first day, for the link's host's published products, as `planDay()` does, so a list never says something the total won't.
  - **Stays are ranked at the price paid.** "Stays that fit" scores and compares ("… more and roomier") with the card's prices for the stays on it.
  - **Two routes.** `POST /api/plan/company-prices` gives unit prices by slug for a day; `POST /api/stays/suggest` is the public GET with the link's token. Both take the token in the body, because an address is written to the access log (D256). An ended link is 410, as the quote answers; the lists then show usual prices.
  - **For reading only.** No amount from these lists is ever sent back: the quote and the booking work theirs out again (D35, D39).
  - **Not in this:** the public pages outside the planner (home, Stays, an experience's page, saved lists) show usual prices, and so does a group's shared plan, which a company link doesn't price (D256). The AI concierge's replies also use the usual prices for now (#713).
  - **Never out of step with the total.** The lists drop the company's prices as soon as the day changes or the link is forgotten, here or while booking, and ask again when the signal is back. Only an ended link shows usual prices for the stays; any other failure shows none until it can be asked again.
  - **The privacy notice** says the browser keeps the link, the company's name and its last day, and sends the link with prices and bookings (it had been missing since D256).
- **Why:** #641. The issue offered a label saying "usual price" instead. That would have told people their company's price exists without saying what it is, on the screen where they choose.
- **Replaces:** D256's "The stop lists and suggestions still show usual prices (#641)".
