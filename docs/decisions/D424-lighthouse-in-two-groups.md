## 2026-12-27 — D424: The Lighthouse gate runs in two groups, public pages and a guest's own

- **Decision (#996; adds to D233, D286, D344 and D400):** `smoke.yml` runs nine groups side by side, not eight.
  - **lighthouse:** the public pages: the home page and its doors, the planner, every occasion, Saved, gift cards, Near you, Help, a stay, an experience, and a walk with its trail. It needs no other check to run first.
  - **lighthouse-trips** (new): the pages other checks leave behind: a booking, the day itself and the family's page, shared plans, an album, a flat's card, a trip to rate, a hunt, People around, an organiser. Those checks run in it first, and so does the app-on-the-phone check (#980).
  - **Every page is still measured three times on the same profile, against the same bars (D52, D53).** A page a check should have left and didn't still fails the step, after the others are measured.
- **Why:** the group took 19 to 22 minutes of its 25 on 26 and 27 December, about 17 of them Lighthouse at 25 seconds a page. Two more pages a batch would have cut it off with nothing wrong. By those times each half takes about 13 minutes.
- **Cost:** the new group repeats about a minute and a half of set-up. The slowest group is now company, at about 19 minutes.
- **Replaces:** D400's eight groups.
