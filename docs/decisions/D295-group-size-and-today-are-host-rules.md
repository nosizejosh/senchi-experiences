## 2026-12-24 — D295: The quote group size and Today's windows are host rules, with the platform's in System → Bookings

- **Decision (#674, D267):** three of D270's numbers become a group of their own, **Group size and Today** (`rules.host-bookings`), on D271's host-rule pattern: 82Brands sets the platform's in System → Bookings, a host's owner may set its own in **Settings → Booking rules**, and **Use the platform's** goes back. Defaults and bounds don't change:

  | Setting | Default | Bounds |
  | --- | --- | --- |
  | Groups larger than this ask for a quote (D5, D81) | 10 | 2 to 100 |
  | A quote request shows as late after | 24 hours | 1 to 168 hours |
  | Balances show on Today this long before they fall due | 7 days | 1 to 30 days |

  - **Whose number a day uses:** the one host selling its published stops, or, when none is published yet, the one listing them: the host its booking would go to. A day with stops from two hosts can't be booked, so it follows the platform's.
  - **What guests and agents read is that day's host's own number.** A day's quote answers with it (`quoteAboveGuests`, and `hostPrices` on the site's; in `/api/v1`, additive: 1.4.0), so the Book sheet, the concierge and AI assistants say it. The API's description can name only one number, so it gives the platform's as the usual one and points to the answer. It isn't in the booking terms, so it changes no terms version.
  - **The Book sheet follows the server's rule (#702).** It decided by whether every stop had a price, so a group of 12 on a priced day read "Hold my places and pay" for what the server takes as a request. Now the planner's button says **Ask to book**, and the sheet says why ("Groups over 10 are priced by your host first, so this is a request…"), what it comes to at the usual prices, and **Send my request**, with no offer-code box (a code can't come off a day the host prices, D100).
  - **Forward only** for the group size: a booking or request already made keeps its status. Today is a view, so it and the late email follow the two windows at once. Today's list is now called **Balances coming due**, since a host may choose more than a week.
  - **Nothing moves on release:** migration 0093 copies the platform's stored numbers and their history to the new group; `rules.booking` keeps its old copies, unread, for code from before.
  - **The occasion pages say it too:** "1 to 10 people; more than 4 by quote" is the host of the occasion's own stops', and no seeded wording names a number. An occasion's own largest group still caps the planner: a host that takes 16 raises nothing on an occasion for up to 10.
- **Why:** Josh, 19 Dec (D267): a rule the host should choose is the host's. A host with a bus and one with a canoe take different groups.
- **Replaces:** D270's three rows and its "they keep this platform default until hosts set their own".
