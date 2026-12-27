## 2026-12-26 — D400: The smoke test's admin and guest groups are each split in two

- **Decision (#977; adds to D233, D286 and D344):** `smoke.yml` runs eight groups side by side, not six.
  - **admin:** the seeds' second run, row-level security, the backup, the smoke lines, security, sign-in, Test Lab, Ask Help, the back office's lists and alerts, rate limits and the restart.
  - **people** (new, from admin): a guest's data and retention, the Guests list, bookable themes and first days, businesses and makers that sign themselves up, partners' photos and checks, files, staff photos, logos, and both WhatsApp checks.
  - **guest:** the public API and agents, compression, axe on the guest pages, offline, the guest flows and the treasure trail.
  - **browser** (new, from guest and payments): the back office's accessibility gate, ui-sweep's self-test, the signature moments, the content security policy, the back office, Google linking, changing the sign-in email and both concierge checks. The seven after the gate were moved to payments on 26 December so guest would end in time.
  - The ratings, trip, in-stay and booking-page checks run in **browser** as well as guest and lighthouse: they leave the back office gate the bookings, orders and partner trips it opens. `smoke-groups.test.ts` now fails the gate in a group with no trip.
  - **The limit stays 25 minutes, and no check or bar changes.** By the step times of three green runs of 26 December: admin about 12 minutes and people 14 (from 22), guest about 17 and browser 16 (from 20 to 25), payments 16 (from 16 to 21).
- **Why:** #971's guest group and #969's admin group were cancelled at 25 minutes with nothing wrong. Raising the limit would only move the next cancellation (D344).
- **Cost:** each new group repeats about two minutes of set-up, and the four steps above run a third time (about a minute).
- **Replaces:** D344's six groups.
- **Not done:** lighthouse took 20 to 22 minutes in the same runs, the next one to reach the limit.
