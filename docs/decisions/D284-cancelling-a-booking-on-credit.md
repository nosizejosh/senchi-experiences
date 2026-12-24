## 2026-12-24 — D284: Cancelling a booking on credit can invoice what its terms keep, and lists the bank transfers to pay back

- **Decision (#632):** a new setting in **System → Bookings**, Companies and credit, **When a booking on credit is cancelled**:
  - **Finance invoices the charge and pays transfers back by hand** (the default, as D254 built it). Nothing about cancelling changes, except that the window now says what the terms keep.
  - **Invoice the charge, and list what to pay back by bank.** To be switched on once Finance and the accountant have agreed the invoice's words and its taxes. It applies to bookings cancelled from then on.
- **When the app settles it:**
  - **The charge** is what the booking's own cancellation terms keep on the day (D84's line rule), whether or not anything was paid. A full refund, or a partner's no, charges nothing.
  - **The invoice.** In the same step as the cancellation, a new invoice for the charge replaces the trip's, which becomes void and names it (D224's series, one in force). One line, **Cancellation charge**, with each tax of the trip in proportion, as the monthly totals count the taxes in money that is kept (D215). It carries the company's purchase-order number. With nothing to charge, the trip's invoice is void and none replaces it.
  - **Due** by the booking's own net days after the day it was cancelled: the days it was given on credit, counted from the day the debt became this one.
  - **Paid** by the invoice's link or by bank transfer, as any booking on credit (D254). The booking stays **cancelled**. The charge counts against the company's credit, and can be overdue; its reminders go as D283's do.
  - **Money already in.** Bank transfers cover the charge first, then Paystack's payments. What is over goes back: Paystack's by the app, in the cancellation as always (D84); only transfers above the whole charge are left to a person, because the app can't send a bank transfer. Transfers first means as little as possible has to go back by hand.
  - **Paying a transfer back.** The Company card says how much. A **sys-admin with two-step sign-in** sends it from 82Brands' account, then records the day and the bank's reference, ticking that it was sent. Never more than is owed back, under the booking's lock. It is a row like any transfer (`bank_transfer.direction = 'out'`), so it can be reversed with a reason. A booking that charged nothing becomes **refunded** once everything has gone back.
  - **A payment that crosses the cancellation** (a checkout opened before it) keeps only the charge; the rest is refunded by itself, even when that is part of the payment.
  - **Partners** are owed their share of a late cancellation on the payout list, though the company hasn't paid yet: 82Brands carries the credit (D254).
  - **What staff saw.** Confirming names the charge as well as the refund; if either changed, nothing is cancelled (409).
- **Fixed guarantees (D193), not settings:** the charge is only ever what the terms keep; the amounts are worked out on the server; money is recorded as in or out only by a sys-admin with two-step sign-in.
- **For Finance and the accountant before it is switched on:** whether a cancellation charge carries VAT and the levies as the trip does; whether voiding the trip's invoice is enough or a credit note is needed.
- **Schema:** `booking.cancel_charge_pesewas` and `bank_transfer.direction` (`in` by default), both additive (migration 0085).
- **Why:** #632. A charge invoiced by hand sat outside the app: it wasn't in the company's credit, on the payout list or in any reminder, and a transfer owed back was on nobody's list.
- **Replaces:** D254's limit "cancelling a booking on credit ends its invoice … a bank transfer is paid back by Finance outside the app", when the setting is on.
