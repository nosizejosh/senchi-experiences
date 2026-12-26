## 2026-12-25 — D342: Money on its way back is not kept, for affiliates, referrers and a company's credit

- **Decision (Josh, 25 Dec 2026, #791):** a refund Paystack is still working on, or gave no clear answer to (D318), counts as gone, as it already does on the booking itself. So does a payment held to be sent back (D268).
  - **An affiliate's earning** is worked out once and kept, so it waits while any refund of the booking is on its way. The hourly job works it out once every refund is settled: paid out, or failed and dealt with (its item in System → Payments card 8 marked resolved), since a failed one is still owed and may be sent again.
  - **A referrer's reward** is one fixed amount for a trip that kept some money. It waits while everything left may be going back, or a failed refund is still owed; when some is sure to stay it is given.
  - **A referral code of the guest's own** is given once money stays, so the same.
  - **A company's credit left** is worked out afresh each time: money on its way back is owed again at once, and comes off again if the refund fails.
- **Why:** a paid trip refunded in full while Paystack was still working on it earned once and for good, and a company could go on credit with money already leaving.
- **Replaces:** in D171 and D254, that only a refund Paystack has paid out comes off.
- **Good to know:** this relies on D318 (a refund with no clear answer stays pending) and #777 (real refund notices are read): without them a refund could read failed, or stay pending, wrongly. How much a part refund takes off an affiliate's share is unchanged: only Paystack's fee follows the money, the margin comes from the stops' prices.
- **Added 26 Dec 2026 (Josh, #899):** every refund of a booking on credit is owed again, a goodwill one too. A booking already Paid goes back to confirmed when a refund of it starts, so its pay link, its reminders and Today ask for the money, and it is Paid again once that is in or if the refund fails.
