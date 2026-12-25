## 2026-12-24 — D334: Guests who went rate each stop on their booking page; a product shows its rating only once enough have

- **Decision (Josh, 24 Dec 2026; #742):**
  - **Who:** whoever holds the booking's link, for a trip that went ahead, for the stops that were on it. One rating a booking for each stop, so nobody else can rate and nobody can twice.
  - **When:** **How was it?** opens on the booking page on the day that message is set to go (System → Reminders: the day after, and off when that is off), and stays open 30 days. They can change their rating until then.
  - **What:** 1 to 5 stars, and up to 400 letters if they like.
  - **What a product's page shows:** nothing until 5 bookings have rated it. Then the average to one decimal, the number of ratings, and up to 6 guests' words, newest first. No name, date, booking or stars beside the words. The guest is told this before they send.
  - **Structured data** has the same average and count, from the same moment, and never the words (D96). It goes only on a product with a price: schema.org gives a rating to a Product or a Service, not to a trip.
  - **Settings** (System → Bookings → Ratings from guests): ratings needed (5; 3 to 50), days open (30; 7 to 60), words shown (6; 0 to 12). Three is the floor, because fewer could point to one guest.
- **Forgetting a guest** clears their words, on the page too, and keeps the stars, which say nothing about who gave them. Their copy has both. The privacy notice says so.
- **The WhatsApp message doesn't link to the page yet.** Its words are the ones sent to Meta for approval and still ask for a reply in the chat, which goes to the Inbox as before. A button means a changed template and a new approval: #773.
- **Why:** #742, left from D292. Guests choosing between partners they don't know had only our word for it.
- **Not in this:** ratings on partner pages, in lists, in the public API, or from each person in a group (#774).
