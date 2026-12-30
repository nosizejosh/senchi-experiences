# 17 Payments and payouts

Decisions: D6 (82Brands is the seller), D12 (payouts ported, off by default), D23 (admin-only test endpoints, console), D25 (OTP approval). User-facing version: `manual/03-payments-console.md`; test run: `paystack-test-guide.md`.

## Rules

- **Money units:** amounts are integer **pesewas**; currency `GHS`; channels `mobile_money` and `card`.
- **References:** `<booking-code>-<attempt>` for collections; payouts use the adapter's `generateReference()` (`snch_po_…`).
- **Who marks money received:** the browser never does. A booking is paid only when the server has verified the transaction with Paystack (`verifyTransaction`) and the amount, currency and reference match.

## Collections

1. **Start the checkout:** `POST /api/payments/initialize`. It is sys-admin only until slice 3, when guest checkout starts from a booking whose amount the server computes. It returns Paystack's `authorizationUrl`.
2. **The guest returns:** Paystack sends the browser back to `callbackUrl?reference=…`, and the server calls `GET /api/payments/verify/:ref`.
3. **The webhook arrives:** `POST /api/payments/webhooks/paystack`.
   - **Read first:** the raw body, before anything parses it.
   - **Signature:** the dual-signature check (`Paystack-Signature` with the `whsec_` secret, 300 s window; otherwise the legacy `X-Paystack-Signature` with the secret key).
   - **Stored, then a job (#37, D71):** the notice goes into `payment_event` with the unique key `${event}:${data.id}` (a repeat is stored once and still answered 200; a refund notice with no id is keyed by our own refund reference, or stored each time, #777, D341), the answer is 200 at once, and the `payments.event` job processes it. Only ids, references, amounts and statuses are kept (`noticeData()`), never customer data.
   - **`charge.success`:** re-verified with Paystack, then checked against our `payment` row and applied to the booking (`settleCharge()`, `docs/code/34-bookings.md`).
   - **`charge.dispute.create`** (#1126, D478): a chargeback. Kept by its payment and the amount disputed, and moves nothing here: the dispute is answered in Paystack, and it opens a corrective action ([83](83-corrective-actions.md)).
   - **Refund events:** settle the `payment_refund` row they name.

## Refunds

`POST /api/payments/refunds` (sys-admin) takes `{reference, amountPesewas?, madeFor?}` (`goodwill` or `cheaper_day`, D395; left out, as `rules.refunds` `byHand` says). A booking's payment goes through `refundPayment()` (D70); a console test charge follows the steps below:

1. Validates the reference format.
2. Verifies that the payment succeeded.
3. Writes its item for card 8, then sends through `refundOnce()` with the item's id as the reference; the item goes once Paystack answers.
4. Writes an audit entry.

It sends through `refundOnce()` (`paystack.ts`, #778, D368): with no clear answer it asks `findRefund()` (`GET /refund?reference=`) for our own reference, takes the refund if it is there, and sends once more with the same reference only if Paystack answers with an empty list. Still unclear (`RefundUnclear`, #752, D318), it answers 502 "may have gone" and raises it (`refund_unsent:<refund id>`, or `console_refund_unclear:<reference>:<time>` for a payment with no booking; that item is written before Paystack is asked, its id is the refund's reference, and it is deleted once Paystack answers, #847). After any trouble with the second send Paystack is asked again, and a no counts as one only if nothing was sent moments before. Every five minutes the sweep looks for those still unclear, once an hour each for 30 days: `closeUnansweredRefunds()`, `closeConsoleRefunds()`, `closeUnansweredBuyerRefunds()`. Another refund of the same reference is refused (409) until a person marks it resolved: for a booking's payment, `prepareRefund({ byHand })` looks under the payment's lock for a pending refund with no Paystack id and no resolved item, so one still being sent counts too; for the rest, an open item.

Paystack confirms with `refund.processed` / `refund.failed`. For refund events the stored reference is the **payment's** (`transaction_reference`), not the refund's own. Paystack's documented refund notice has **no `id`**, `amount` as text and `refund_reference` null, so each refund is sent with our own `reference` (the refund row's id, a gift card's ledger entry, or for a payment with no booking its item's id) and a notice is matched without an id (`settleRefund()`, `34-bookings.md`). In checks, send refund notices with `refundNotice()` (`scripts/lib/money-test.mjs`): it has the documented shape.

## Payouts

- **Code:** `server/services/payouts` holds the adapters (Paystack, Flutterwave, PawaPay) and routing per country (Ghana → Paystack).
- **Master switch:** `NUXT_PAYOUTS_ENABLED`.

**Partners' shares at checkout (#67, D290):** `initializeCheckout()` takes `split` (flat shares to subaccounts, the fee on the main account) and `verifyTransaction()` returns `splitShares`, read only from a complete record. The payout service's `createSubaccount()` exists on Paystack only. How it is used: `38-payouts.md`.

How a payout runs:

1. `POST /api/payments/payouts` (sys-admin) creates the recipient, then the transfer. The response `status` is `pending`, `success`, `otp` or `failed`; `providerTxId` is Paystack's `transfer_code`.
2. **`otp`:** Paystack's transfer approval is on and a code has gone to the business owner's phone. `POST /api/payments/payouts/finalize` `{transferCode, otp}` calls `/transfer/finalize_transfer`; `POST /api/payments/payouts/resend-otp` `{transferCode}` calls `/transfer/resend_otp` (`reason: resend_otp`).
   - Both are sys-admin only and audited (`payout_otp_finalize`).
   - The OTP is never logged or stored.
3. **Outcome:** it arrives as `transfer.success` / `transfer.failed` / `transfer.reversed` on the webhook. From slice 4, a failed or reversed payout goes back on the payout list as owed.

## Errors

Paystack refusals become 502 with Paystack's own message (`paystackError()`). Payout adapters return `{success: false, error}` rather than throwing.

## Tests

- **Unit:** `tests/unit/payments/*` covers the client, the webhook signatures, the payout adapters, OTP approval and error mapping.
- **Smoke test:** signed-out calls to every payment route get 401.
