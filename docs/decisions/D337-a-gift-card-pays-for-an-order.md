## 2026-12-24 — D337: A gift card pays for all of an in-stay order, or none of it

- **Decision (#724):** the order page, and an order still waiting to be paid, offer **Pay with a gift card** while cards are sold or any still holds money, as the booking page does (D170). The card must hold enough for the whole order. If it doesn't, nothing is taken and the page says what is on the card and what the order costs.
  - The payment is a row like any other, pointing at the order, and the order joins the booking by the same function as a Paystack payment (`settleOrderPayment()`), under locks on the booking, the order and the card. Two taps pay once.
  - What goes back for it (the host can't do it, the guest cancels) goes back **onto the card**, at once, never to cash (D170).
  - Tries at a code share the booking page's limits, per address and per booking.
- **Why:** a booking can be part card, part MoMo, because it is refunded as a whole. An order is refunded thing by thing, and one paid two ways would need a rule for which way each dinner goes back. All or nothing needs none, and an order is small.
- **Replaces:** D310's "MoMo or card only".
