## 2026-12-25 — D341: A refund notice needs no id: it is matched by our own reference, or by its payment and amount

- **Decision (Josh, 25 Dec 2026, #777):** Paystack's documented refund notice has no `id`, its amount is text, and its `refund_reference` is null in the sample. So:
  - **Every refund of a booking's payment goes out with our own reference,** the refund row's id; one to a gift card's buyer with the ledger entry of that try. Each is used once. A console test charge has no row, so no reference.
  - **A notice finds its refund** by Paystack's id when it has one; else by our reference; else by the payment's reference and the amount. Of two refunds of the same amount on one payment, the oldest still on its way.
  - **What isn't sure is raised, never guessed,** in System → Payments card 8, and the refund stays pending: the same words again once one of that amount already stands that way (a repeat, or the other one: nothing tells which; a person looks, and the site can't close it yet, #778); an amount that isn't the one on its way; "failed" on a payment where a refund of that amount got no clear answer (D318).
  - **"Paid back" closes a refund whose answer was lost** (D318), by our reference or by payment and amount.
  - **Repeats:** a notice with an id or our reference is stored once, as before. One with neither is stored each time.
  - **A 409 to our reference** means that refund is there already, so it is no clear answer, not a no.
- **Why:** with no id the webhook answered 400, so a real refund would never have been marked paid back: no refunded booking, no receipt, not in the month's totals. The checks' stand-in sent an id, so none of them saw it.
- **Replaces:** in D71, that every notice is known by its event and data id; in D318, that nothing closes a refund with no clear answer.
- **Not done here:** asking Paystack (`GET /refund?reference=`) about a refund that was raised: #778.
