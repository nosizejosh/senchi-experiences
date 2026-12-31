## 2026-12-31 — D503: A scout's pay is worked out from the records, and is an affiliate's payout on the platform's own list

- **Decision (#1107):**
  - **Four things earn, each once.** The amounts are settings, with the Senchi Scouts doc's as defaults (D267): **base** GH₵400 and **transport and data** GH₵150 for a month with at least 12 days in the field; GH₵80 for each **verified partner** (D456's fee); GH₵100 for a partner's **first completed booking**, within 90 days of its first day on sale. Each is a line that names what earned it.
  - **A day in the field** is one they logged a visit or added a prospect on. The app has no other record of it until field check-ins are built (#1108).
  - **A first completed booking** is the partner's first whose days are over, that is paid, and whose money was kept. It earns nothing when it came before the fee was earned: that partner sold with us already. It goes to whoever earned the fee for that business.
  - **Its first day on sale** is the first night the pay run sees the product published. The catalogue keeps no such day.
  - **Paid like an affiliate (D228).** A scout has a row among the affiliates, never on a link and never earning a share. So the payout, the transfer and its code, the cap, a reversal, the individuals' withholding rate (D216), the year so far (D225) and Withheld for GRA (D226) are the ones there are.
  - **On the platform organisation's own list,** which no page showed before: 82Brands pays scouts, no host does. That list opens to sys-admins alone. No host, and no one else on 82Brands' team, sees what a scout earns.
  - **Only a sys-admin pays one,** with two-step sign-in. Pay now stays off unless `NUXT_PAYOUTS_ENABLED` is true (D12); without it a sys-admin sends the mobile money and marks it paid, as for affiliates.
  - **Off by default**, in System → Scouts' pay. Switched on, it counts from that moment: a fee earned that morning, or a day in the field before it, was paid by hand and never joins.
  - **Settings apply forward.** A line keeps the amount in force when it was earned; a month's, as the month ended.
- **Why:** pay typed by hand from memory is where a scout is paid twice for one partner, or not at all. The affiliates' path already has every block a payment needs, so a second one would be a second place to get them wrong.
- **Chosen here, for Josh to read:**
  - The issue names neither the 12 days nor the 90. Both are in the Senchi Scouts doc, beside the amounts.
  - The doc pays on Fridays. The list builds on Mondays, as for everyone, and can be built any day.
  - The doc's GH₵100 trial task isn't a line: it is paid before somebody is a scout.
  - GH₵3,000 a month, Finance's cap in the doc, isn't enforced. The page shows what is owed.
- **Kept when things go:** a business that asks to be cleared (D442) takes its name off the lines, and its scout is still paid. What was earned for it is written down before it goes. Days in the field that only that business's visits showed are lost for a month not yet worked out.
- **Extends:** D124, D216, D228, D456. **Changes:** D228's "each earning goes on the list of the host whose booking earned it", for scouts alone.
