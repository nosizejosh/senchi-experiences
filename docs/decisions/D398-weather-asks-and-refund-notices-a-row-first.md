## 2026-12-26 — D398: A weather ask, a move and the notice of a refund to send are on record before they are sent

- **Decision (#949; Josh, 26 Dec 2026: "an outbox row first, then the send"; the rest is Claude's, for Josh to check in the pull request):**
  - **A row first.** Each email to a supplier or to the host's staff about a weather ask, a same-day move, money a change owes back, or a late payment left for the host gets its own row in `message_log` before it is sent, as every WhatsApp message and text already has. The change or stop is marked as told only when nothing is left to try.
  - **Tried again** when the server stopped part way or the email was refused: 10 minutes after the last try, then less and less often, for 23 hours, as a change's outcome is (D361). The same Resend key each time, so nobody gets it twice. One the outbox held, or with no address or no email set up, is final.
  - **Only what was left out.** With two suppliers, the one who was told isn't told again. The WhatsApp message or text to a partner's number follows the same times.
  - **Only while it matters:** an ask while it waits for its answer and the booking stands; a notice while the money is still to be sent.
  - **After a day of refusals a person is told,** once: an item in System → Payments, card 8, says who to call and what to tell them. It covers an ask, a move, a refund to send, and a change's outcome a supplier never heard (D361 left that to the booking's history). Not when the partner's phone got it.
- **Migration 0125** lets `message_log` name `staff` as who a message is for. The check is dropped and put back wider in one transaction, and every row passes it. The migration guard counts any dropped constraint (D173), so Josh labels the pull request, as for 0118.
- **Why:** each was marked as told before it was sent, and nothing took it up again. If the server restarted at that moment, or Resend refused the email, the partner never answered and the guest's change ended on its day; or a guest was owed money and nobody knew.
- **Replaces:** in D181, D229 and D261, "claimed once before sending" for these messages; D361's "Not here".
- **Not here:** a partner's ask on a new booking (`notifyPartnerAsks()`) and the in-stay order notices, which still mark first (#1007).
- The times are code, not settings: they follow Resend's 24 hours (D193).
