## 2026-12-19 — D217: On a split booking everyone in the plan sees who has paid; amounts are the organisers' unless they show them
- **Decision:** #102. The group page's booking card is a payment tracker.
  - **Everyone in the plan** (members, not link readers) sees each payer by first name and where they stand: **Paid**, **Deposit paid**, **Paid part**, **Not paid yet**, **Covered by the organiser** or **Dropped out**, and "2 of 3 have paid" instead of cedis.
  - **Amounts** (each share, what's paid and left, and the group's total paid) are shown to the organisers and to each payer for their own share only. An organiser can tick **Show everyone's amounts to the group** (`group_plan.show_amounts`, off by default) and untick it again.
  - Organisers also see when each payer was last reminded (D218).
  - The page's money stamp, which members' phones compare to know when to refresh, is a hash, so it carries no amount.
- **Why:** issue #102: "Everyone sees who has paid (amounts visible to the organiser only, by default)". A group often splits unevenly (by choices, D177; a team budget, #103); nobody should learn what a friend's or colleague's part cost unless the organiser chooses to share it.
- **Replaces:** D177's "members see … each payer's share by first name, what's paid and left" for members who aren't organisers.
