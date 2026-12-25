## 2026-12-25 — D352: When and who is one line and one sheet, with a price on every answer and every night

- **Decision (Josh, 25 Dec 2026, #827; canvas "One slide-up sheet, two uses": B's quick answers, A's calendar):**
  - **On the page, one line** ("Fri 25 → Sun 27 Dec, 2 nights, 2 guests") with **Change**, on the Stays door and in a stay's booking box. It replaces the When chips, the date field and the Nights and Who steppers. What is chosen goes in the address, so Back, a reload or a shared link keep it.
  - **Quick answers first:** this weekend and next (the whole weekend, or its last night), and a midweek escape, each with its price. **Cheapest weekend** picks the lowest of the next six and shows only when they don't all cost the same.
  - **Pick dates** opens the calendar in place: weeks that scroll, two taps (arrive, leave), nights worked out. A stay's own page opens on it. Every night has its price; one that can't be booked says why and which are free near it. A taken night is still a day to leave on.
  - **A price is one stay's for all the nights,** the lowest free one for that many people, by the quote engine (`GET /api/stays/nights`); never each night's cheapest added up. On a stay's page it is that stay's.
  - **Who is adults, children and a cot.** Children count towards the beds; a cot doesn't, and is passed to the host (D354). No stay says yet whether it takes them (#866).
  - **Say it** fills the same sheet: day, nights, weekend, people, children, cot.
- **Why:** a single date and two steppers hid the two things a guest weighs, the price and which nights are free. Most want a weekend, so its price comes before a calendar.
- **Replaces:** D44's "asks when, nights and who" as chips and steppers; #824's date chip.
- **Not here:** putting different stays together for a group in the prices (#867).
