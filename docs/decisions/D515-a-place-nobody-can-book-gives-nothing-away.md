## 2027-01-01 — D515: A place nobody can book yet gives nothing away

- **Decision (#1128):** a page for a place that can't be booked says its area and its nearest town, and nothing nearer. No contact, no rate, no pin, no gate link and no way there, on the page, in what the page was made from, in the sitemap, `llms.txt` or JSON-LD.
  - **It has no way in.** The guide reads the atlas through one function, `guideEntries()`, which doesn't give those. A unit test fails if it starts to.
  - **The map's glow sits on the town,** not around the place, and a place with no town we know within 8 km has no glow and says only its area. A circle drawn round the real spot gives the spot away.
  - **Words are checked** for a price, a number, an email, a link, a pin, turns and landmarks on the way there, and the name or number of whoever we ask for. What a person means can't be checked, so whoever publishes reads it too.
  - **The public API lists only what can be booked** (`GET /api/v1/guide`, v1.9.0), and names the experience to book.
  - **How many are waiting is never said to guests** (Josh, 1 Jan 2027): it would tell a competitor, and whoever runs the place, what it is worth.
  - **Once it can be booked** its price, photos and place come from its own public page, and from nowhere else.
- **Why:** finding these places is the work. Giving one away costs us it, and puts somebody at a door that never agreed to it.
- **Builds on:** D34, D382, D455, D470.
