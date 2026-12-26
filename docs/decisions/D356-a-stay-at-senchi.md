## 2026-12-25 — D356: "A stay by the Volta" is "A stay at Senchi", and an occasion's address can differ from its id

- **Decision (Josh, 25 Dec 2026, #880):**
  - The occasion is called **A stay at Senchi**, at `/stay-at-senchi` and `/plan/stay-at-senchi`. The old addresses go on to them for good (301), with whatever followed.
  - **Its id stays `stay-by-the-volta`**: in bookings, saved and shared plans, offer codes, what a product suits, and `/api/v1`, whose `url` and `planUrl` give the new address. An id is never changed; only the address and the name are.
  - Addresses that differ from the id are listed in `layers/themes/shared/utils/occasionAddress.ts`, and every link to an occasion or its planner is made there.
- **Why:** Senchi is about 15 minutes from the lake and never called lakeside (the brief). The name put the stay on the water, on the site and in search results. Changing the id as well would break plans saved on phones, links already shared and assistants that know it, for nothing a guest sees.
- **Replaces:** the name in D44; closes what #646 left open.
