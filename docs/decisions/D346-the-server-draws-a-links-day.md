## 2026-12-25 — D346: A planner link that names its stops is laid out on the server

- **Decision (#808):**
  - **The link's own day comes with the page.** For `/plan/<occasion>?stay=&with=&date=&guests=&nights=` the server lays out the stops the address names, on its date and for its group, with the offers that sit among them (the airport drop-off, the night). The occasion's own day is never drawn first.
  - **Only what the link needs travels with it:** the products it names and the airport drives, not the whole list.
  - **Prices still come only from the quote engine,** asked by the phone once the page is open (D39). The address still clears, so a reload keeps the guest's own changes.
  - **The speed gate opens such a link** (`lighthouserc.cjs`), so a shift there fails a pull request.
- **Why:** Shared plans, saved lists, a stay's page and keep or skip all open this address. The page drew one day and then another over it: a layout shift of 0.23 against a bar of 0.1 (D52).
- **Replaces:** laying the link out in the browser after the page loads (#196).
