## 2026-12-26 — D387: The app is offered in the page, and opens on the trip

- **Decision (Josh, 26 Dec 2026, #980: A on the canvas):**
  - **A card in the page** offers the app at two moments: once booked, on the booking page under Next up, and on a plan the guest comes back to, after the day. Never while they pay, never on the day itself (the Now card leads), never inside the app. Its button is the quiet one, beside **Not now**. Get the app stays at the bottom of every page.
  - **Phones and Android tablets**, drawn by the server with the page, so nothing moves. Not laptops, where a home screen means little, nor an iPad, which tells the server it is a Mac: both have Get the app. (The issue had asked for the card there too.) Where Chrome has offered to install, the button installs; on iPhone it shows three pictured steps; in any other phone browser, the two taps in its menu.
  - **Not now** lasts, on a plan and on a booking apart. When the card shows, and whether it comes back, are settings (System → Planner, D267).
  - **Quiet occasions:** plain words, no picture, and only once booked.
  - **The icon taken off but the app still there** (Android): Get the app says so, and how to drag it back or uninstall it.
  - **The app opens on the trip.** On Android it starts at `/open.htm`, a small page kept on the phone that goes on to the guest's next trip, the soonest whose booking page was opened on that phone, or to the plan they added, until its last day. On iPhone, where a home-screen app shares nothing with Safari, a booking and the planner link a manifest with no start address, so the icon opens the page it was added from (a plan goes as its share link).
  - **A booking's link is never in a manifest.** Chrome on Android sends a manifest's start address to Google to make the app, and the link opens the booking.
  - A booking's and a plan's pages are kept on the phone for 60 days, not 7, so they open with no signal weeks later.
- **Why:** Josh took the old icon off his phone and couldn't find how to put it back; the only way in was a link in the footer. The app also opened on the home page, so "your trip, one tap away" wouldn't have been true.
- **Replaces:** in D50, the footer as the only way in, and `/?source=app` as the start address.
- **Known limits:** an iPhone's icon keeps the address it was added from, so a trip's icon stops working when its link ends (60 days after the trip), and a second trip is a second icon. A plan's link doesn't carry chosen times, flights, wishes or a company's prices, so the card isn't offered on an iPhone while planning by a company's link. Storage off: no card on that phone, or the app opens on the home page. Apple's behaviour can't be tested in CI: test plan N3 is on a real iPhone.
