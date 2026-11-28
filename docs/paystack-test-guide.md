# Paystack Staging Test Guide

Run these steps once the app is deployed to Railway staging.  
**Prerequisites**: staging URL known, Paystack test keys set in Railway variables.

---

## (a) Start a GH₵1 test checkout

```bash
curl -s -X POST https://<staging-url>/api/payments/initialize \
  -H "Content-Type: application/json" \
  -d '{
    "amountPesewas": 100,
    "email": "test@example.com",
    "bookingCode": "SNCH-TEST",
    "attemptNumber": 1,
    "callbackUrl": "https://<staging-url>/booking/confirm"
  }'
```

Expected response:
```json
{
  "authorizationUrl": "https://checkout.paystack.com/...",
  "accessCode": "...",
  "reference": "SNCH-TEST-1"
}
```

Open `authorizationUrl` in a browser.  
Use Paystack test card: **4084 0840 8408 4081**, CVV: **408**, Exp: **any future date**.  
Or test mobile money: provider **MTN**, number **0551234987**, PIN **1234**.

---

## (b) Register staging webhook URL in Paystack dashboard

1. Log in to [dashboard.paystack.com](https://dashboard.paystack.com) and switch to **Test** mode.
2. Settings → **Webhooks** → Add endpoint:
   ```
   https://<staging-url>/api/payments/webhooks/paystack
   ```
3. Save. Paystack sends a test `charge.success` event immediately after registration.

**Verify in Railway logs** (Deployments → Logs):
- Look for: `[webhook] Received event: charge.success, ref: ...`
- Confirm no `401 Invalid signature` errors (dual-sig verification passing).
- Confirm idempotency: the same event id should appear only once even if Paystack retries.

**To trigger a live test** after completing the checkout in step (a):
- Watch for `charge.success` in Railway logs within ~10 seconds of payment.
- Confirm `processed_webhook` table has one row for the event id.

---

## (c) Test payout flow

> **Note**: `POST /api/payments/payouts` does not exist yet — it is planned for a future slice.  
> This step describes the intended test procedure for when that endpoint is built.

When the endpoint exists:

```bash
NUXT_PAYOUTS_ENABLED=true  # set in Railway Variables for this test only

curl -s -X POST https://<staging-url>/api/payments/payouts \
  -H "Content-Type: application/json" \
  -d '{
    "bookingRef": "SNCH-TEST-1",
    "recipientCode": "RCP_...",
    "amountPesewas": 100,
    "reason": "Test payout"
  }'
```

After testing, **remove `NUXT_PAYOUTS_ENABLED`** from Railway Variables or set it to `false`.  
Paystack test transfers do not move real money.

---

## Health check

```bash
curl https://<staging-url>/api/health
# → {"ok":true,"ts":"...","db":true,"worker":true}
```

Both `db` and `worker` should be `true` once `NUXT_DATABASE_URL` is set in Railway.
