# Paystack test guide

What each card does is explained in [`manual/03-payments-console.md`](manual/03-payments-console.md).

Run this on the Railway deployment (`https://senchi-experiences-production.up.railway.app`) with **Paystack test keys**. The site isn't public yet, so this deployment is our staging. It is all done in the browser, from **System → Payments** in the dashboard (D23); no terminal needed.

**Before you start**
- Railway variable `NUXT_PAYSTACK_SECRET_KEY` is your **test** secret key (`sk_test_…`). With a test key, no real money moves.
- `NUXT_PAYSTACK_WEBHOOK_SIGNING_SECRET` stays empty until Paystack shows one; the legacy signature is used meanwhile (PR #6).
- You are signed in as the sys-admin, with **two-step sign-in turned on** (Settings → Security; D61). Without it, checkout, refunds and payouts are refused.

---

## 1. Register the webhook URL (once)

1. [dashboard.paystack.com](https://dashboard.paystack.com) → switch to **Test mode** (toggle at the top).
2. **Settings → API Keys & Webhooks** → **Test Webhook URL**:
   ```
   https://senchi-experiences-production.up.railway.app/api/payments/webhooks/paystack
   ```
3. Leave **Test Callback URL** empty: each checkout sends its own.
4. Save.

## 2. Pay GH₵1 with a test checkout

1. Dashboard → **System → Payments** → card **1**. Leave GH₵1 and your email → **Open Paystack checkout**.
2. On Paystack's page, pay with either:
   - **Mobile money:** MTN, number `0551234987`. No PIN or OTP in test mode.
   - **Card:** `4084 0840 8408 4081`, CVV `408`, any future expiry. No PIN or OTP.

   (Paystack's current list: [test payments](https://paystack.com/docs/v2/gh/developer-tools/integration/test-payments).)
3. Paystack sends you back to the Payments page. Card **2** shows the result the server got from Paystack: status **success**, GH₵1.00, the channel used.
4. Click refresh on card **5**. Within a few seconds a `charge.success` row appears with the same reference.

**Pass:** status success in card 2 and one `charge.success` row in card 5.
**If card 5 stays empty:** the webhook URL in step 1 is wrong or not saved, or the signature failed. Railway logs show `401` on `/api/payments/webhooks/paystack` if the signature failed.

Run it once more: a new reference every time (`TEST-…-1`), and still one row per payment. Paystack retries are ignored.

## 3. Refund it

1. Scroll to card **5** and click **Refund** on the `charge.success` row. That's a full refund of that payment, with nothing to type. For a partial refund, use card **3** instead: it is filled in with your latest payment's reference; enter an amount → **Refund**. Never type the example text: the reference must be exact (letters, numbers and dashes).
2. A toast confirms; card 3 shows the refund id and status (usually `pending`).
3. Refresh card **5**: a `refund.processed` row appears. In test mode this can take a minute or more.

**Pass:** `refund.processed` row with the same reference.

Optional:
- **Partial refund:** refund GH₵1 of a new GH₵2 payment. Paystack sends nothing under GH₵1.
- **Failed refund:** pay with card `4084 0800 0067 1803` (CVV `180`), then refund it. Expect a `refund.failed` row.
- **Our own reference on a refund** (#778, D368). The site asks Paystack for a lost refund by our reference, sends it again only when Paystack answers with an empty list, and relies on Paystack refusing the same reference twice. First pay a new **GH₵2** test payment (step 2) and copy its `TEST-…` reference. Then paste this one line in PowerShell. It asks for the **test** secret key (`sk_test_…`), which isn't shown or saved, then the reference.

  ```powershell
  & { [Net.ServicePointManager]::SecurityProtocol = 'Tls12'; $k = [Net.NetworkCredential]::new('', (Read-Host 'Paystack test secret key' -AsSecureString)).Password.Trim(); if ($k -notlike 'sk_test_*') { 'Stopped: that is not a test key'; return }; $pay = (Read-Host 'TEST- reference of the payment').Trim(); $h = @{ Authorization = "Bearer $k" }; $u = 'https://api.paystack.co/refund'; $ref = 'try-' + [guid]::NewGuid(); $body = @{ transaction = $pay; amount = 100; reference = $ref } | ConvertTo-Json; $look = { Invoke-RestMethod "${u}?reference=$ref" -Headers $h }; $send = { Invoke-RestMethod $u -Method Post -Headers $h -ContentType 'application/json' -Body $body }; $n = 0; foreach ($c in $look, $send, $look, $send) { $n++; "--- Answer $n"; try { & $c | ConvertTo-Json -Depth 5 } catch { "Refused: $([int]$_.Exception.Response.StatusCode) $($_.ErrorDetails.Message)" } } }
  ```

  **Pass:** answer 1 has `"status": true` and an empty `"data"`; answer 2 is a refund of 100 (pesewas, so GH₵1); answer 3 lists that one refund, with its `transaction` and `amount`; answer 4 is `Refused: 409`. Passed on 26 Dec 2026. Do it again if Paystack says its refunds have changed.

## 4. Pay a partner (payouts)

This switch affects payouts only. Guest payments (step 2) work the same with it on or off.

1. Railway → Variables → set `NUXT_PAYOUTS_ENABLED=true` → wait for the redeploy.
2. Card **4**: network **MTN**, number `0551234987`, GH₵1 → **Send payout**.
3. Card 4 shows the reference (`GH-…`) and status `pending`. Refresh card **5** for `transfer.success` (or `transfer.failed` / `transfer.reversed`).
4. **Set `NUXT_PAYOUTS_ENABLED` back to `false`** (or delete it) when done.

**If card 4 shows `otp`:** Paystack is holding the payout for approval and has texted a code to the business owner's phone. Type it in the box that appears → **Approve payout**. No code? Click **Resend code**. Keep transfer approval switched on: in live mode it protects client money (D25).

**If it fails:** card 4 shows Paystack's message, e.g. transfers not enabled on the account.

**Pay now from the payout list (#46, D124).** With the switch on, the same test key pays a partner's payout from **Back office → Payouts**:
1. In **Partner mobile money for pay now**, register the partner with MTN and `0551234987` (once).
2. On an owed payout, **Pay now** → **Send the transfer**. Test mode usually approves it at once; if a code box appears, type Paystack's code.
3. **Check with Paystack** turns it **Paid**. Step by step: Senchi test plan: payouts, section C; how it works: [`manual/18-payouts.md`](manual/18-payouts.md).

Switch it back to `false` afterwards, as in step 4.

## 5. Health

Open `https://senchi-experiences-production.up.railway.app/api/health` in the browser: `"db":true` and `"worker":true`.

---

## 6. Book and pay a test day (slice 3)

The full guest path with real holds (D69 to D72). Step-by-step tests: Senchi test plan: booking and payment, sections A to E.

1. Card 6: occasion **A stay at Senchi**, a date a month out, guests 2, stops `senchi-f3` → **Book**. Status `awaiting_payment`, held for 15 minutes.
2. **Pay GH₵211.20** → pay on Paystack with a test card → back on this page the status turns `confirmed` within a few seconds, with payment `SNCH-…-1` `success`.
3. Card 5 shows the `charge.success` notice, Handled `processed`, "already applied" (the page's own check got there first) or "booking confirmed".
4. **Pay GH₵492.80** (the balance) → `paid`.

## Record the result

Note pass or fail for each step, with the references, in the pull request or chat that asked for the test. These steps run again in slice 3 against the real booking checkout, and with live keys in slice 5 (a real GH₵1 payment and refund).
