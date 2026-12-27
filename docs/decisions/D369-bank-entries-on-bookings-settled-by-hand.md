## 2026-12-26 — D369: What Finance does by bank on a booking on credit it settles by hand is recorded in the app

- **Decision (#801, for Josh to check in the pull request; of the issue's two ways, the first: record it, and leave the setting's default as it is):** on a booking on credit cancelled while System → Bookings says Finance settles it by hand (D287's default), a sys-admin with two-step sign-in can record, on the Company card:
  - **a transfer received**, such as a cancellation charge the company paid by bank: up to what the trip cost and hasn't had;
  - **a transfer paid back**: up to what the company has in by bank.
- **The app doesn't decide the amounts.** It keeps no charge on these bookings, so it never says what is owed either way, sends no notice and asks nobody for more. The two limits only stop an entry that can't be true. The same amount, day and reference twice is refused.
- **The monthly totals:** each entry counts in Takings or Refunds, with its share of the booking's taxes, in the month the bank moved it (D319). **One thing Finance still takes off Kept by hand:** when nothing was paid by card, the partners' and host's shares of the charge aren't on the payout list, so they aren't in Partners owed or Host owed (#921). **Later (#921, D394):** Finance puts them on the list with a tick.
- **The booking** is refunded once everything that came in has gone back, and cancelled again if that entry is reversed or a charge comes in, as after a cancellation the app settles. A card refund no longer makes it refunded while the company's bank transfers are still held.
- **Older ones too:** a booking already cancelled this way can have its entries added, with the bank's own dates. A month already copied into Money OS then changes, so copy it again.
- **Why:** the app refused both, so a transfer paid back by hand stayed in Takings with nothing in Refunds, a charge paid by bank was missing, and Finance had to correct the month by hand.
- **Replaces:** D319's "A limit", and in D287 that Finance's paybacks and charges on these bookings stay outside the app. Finance still invoices the charge outside it.
