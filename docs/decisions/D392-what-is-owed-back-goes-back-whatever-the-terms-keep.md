## 2026-12-26 — D392: Money already owed back goes back when a booking is cancelled, whatever the terms keep

- **Decision (#924; for Josh to check in the pull request):** when a booking is cancelled, money that was owed back before is set aside first and sent with the cancellation. The terms then work on what is left.
  - **What the host couldn't do** of the guest's in-stay orders, or the guest cancelled in time, and nobody has refunded yet (D312, D338): all of it, from the payment that paid it. Refunded by hand from System → Payments, it isn't sent again.
  - **What a cheaper weather change owes back** and nobody has sent yet, or Paystack refused (D261): the same. A group paying in shares already had this (D288).
  - **Example:** a trip of GH₵1,000 paid, GH₵50 given back as a goodwill, an order of GH₵200 refused and not refunded, and terms that keep the whole trip. The guest gets GH₵200. It was GH₵150: the goodwill was taken out of the order's refund.
  - **The Cancel window says how much of the refund was owed already**, before staff confirm. A weather change's refund is known as sent only from its own button: one made by hand from System → Payments looks like a goodwill, so staff read that line.
  - Alerts asking a person to send that money again are closed with the cancellation, so it can't go twice.
- **Not on a company's credit:** there every refund is owed again (D342) and the company owes its charge whatever came in (D287).
- **A company settled by hand (#926):** an open alert to pay it back is replaced by one for what its terms send back, as the cancellation used to close it with nothing in its place. Where the app settles it, that already worked. A booking on credit can't change its date (D254), so the other half of #926 can't happen.
- **Why:** the cancellation put everything paid in one sum against what the terms keep, so an order's money, never the trip's (D310), filled a hole in the trip's. The alert to refund the order was closed at the same time, so nobody would have sent the rest.
- **Replaces:** in the code of D312, that a refused order's money is part of what the terms are worked out on.
- No migration.
