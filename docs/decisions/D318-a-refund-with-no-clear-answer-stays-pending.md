## 2026-12-24 — D318: A refund Paystack gives no clear answer to stays pending, and a person looks before anything is sent again

- **Decision (Josh, 24 Dec 2026: "must stay pending and be raised for a person, never marked failed and sent twice"; #752):**
  - **Only a clear no marks a refund failed:** Paystack answered 4xx or `status: false`, or the request was never made. A dropped connection, 30 seconds with no answer, a 5xx or an answer that can't be read is **no clear answer**: the money may have gone.
  - **It stays pending**, so it counts as on its way everywhere: nothing the site does by itself sends it again, and the guest isn't told it failed. It is raised once in System → Payments card 8 and by email, saying to look in Paystack, never to refund it from the site.
  - **Every way a refund is sent:** cancelling, a partner's no or silence, a late or second payment, a weather change's three (what it owes back, a late payment, a part that wasn't matched), a split that ended, and System → Payments. In-stay orders (D312) and gift cards sent back to their buyer (D170) already did this.
  - **System → Payments refunds nothing more on that payment** while a refund of it has no answer, even one still being sent, until a person marks its item in card 8 resolved. That includes a gift card's purchase and the console's own test charges, which have no booking to keep a pending refund on.
  - **If Paystack later says a refund on that payment failed,** that is raised too. The refund stays pending, since the notice may be about another one.
  - **Staff read** that it may have gone and that 82Brands is checking, in place of "sent back" or "refused".
- **Why:** a refund marked failed counts as money still owed, so the next retry, or a person, sent it a second time. Paystack stops that only when the payment has nothing left. Finding out late costs a look in Paystack; paying twice costs the money.
- **Replaces:** in D70 and D83, "if Paystack refuses" covered any error; now it is a clear no only.
- **Not done here:** an in-stay order's lost refund is raised twice, by its own code and by the one every refund uses. Nothing closes the pending refund once a person has looked. #778 does it with our own reference on each refund, after a look at a real refund notice (#777).
