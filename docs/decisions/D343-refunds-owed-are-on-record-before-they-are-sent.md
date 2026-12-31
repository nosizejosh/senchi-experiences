## 2026-12-25 — D343: A refund owed after a partner's no, or for a gift card, is on record before it is sent

- **Decision (Josh, 25 Dec 2026, #792: "a row first, then the send, like D318"; how the sweep closes each is Claude's, for Josh to check in the pull request):**
  - **A partner's no, or no answer in time:** every refund it owes is reserved as a pending row in the transaction that cancels the booking, as a guest's cancellation does (D84). Then each is sent. A stop anywhere after the cancellation leaves all of them on record, and the five-minute payment sweep raises each one with no answer after 10 minutes (`refund_unsent`).
  - **A gift card sent back to its buyer** is on hold before Paystack is asked, as before. On hold with no answer kept for 10 minutes, it is raised once for that try. It stays on hold until Paystack says the money is back (D341).
  - **A refund onto a gift card** never goes to Paystack, so the sweep finishes one a stop left half done. The card is credited once per refund, however often that runs.
  - **Nothing is sent to Paystack a second time by the site** (D318): it may have gone, so a person looks.
- **Not covered:** money a company paid by bank transfer (the booking's Company card shows it is owed back, but a stop can lose the notice to Josh), and a stop in the instant after Paystack's clear no.
- **Why:** the booking was cancelled first and the refund rows were written one by one while sending. A restart in between left nothing pending, nothing sent and nothing raised: the guest's money was simply kept.
- **Replaces:** in D80, that a refund that didn't start after a partner's no is picked up by the daily check with Paystack. It never was.
