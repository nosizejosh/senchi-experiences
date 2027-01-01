---
title: "Payment terms: deposits, balances and how to change them"
order: 11
audience: [sys-admin]
---

# Payment terms: deposits, balances and how to change them

Who this is for: 82Brands staff and anyone changing what guests pay when. The rule is decision D57 in `docs/decisions.md`, confirmed by Josh on 4 December 2026.

## The rule (D57)

Every occasion has a payment policy. A quote uses that policy to split the total:

1. **Deposit** = the policy's deposit percentage of the total, **rounded up to the pesewa**. The guest pays it when they book.
2. **Balance** = the total minus the deposit. It is due the policy's number of days **before the trip date**.
3. **Paid in full at booking** when any of these is true:
   - the deposit is 100%, or the policy has no balance days;
   - the balance due date is **today or already past** on the day the guest books.

The planner says it in one line under "What happens when you book". With a balance: "GH₵598.80 when you book, and the other GH₵1,397.20 by Sat 6 Mar". Paid in full: "GH₵1,644, all when you book". The quote API returns the same figures (`depositPesewas`, `balancePesewas`, `balanceDueDate`, `policy`), and only the server works them out.

## Examples (worked out by the quote engine)

Trip on Saturday 13 March 2027:

| Policy | Total | Booked on | When you book | Balance | Balance due |
|---|---|---|---|---|---|
| Standard (30%, 7 days) | GH₵1,996.00 | 10 Jan | GH₵598.80 | GH₵1,397.20 | Sat 6 Mar |
| Standard (30%, 7 days) | GH₵1,996.00 | 5 Mar | GH₵598.80 | GH₵1,397.20 | Sat 6 Mar (tomorrow) |
| Standard (30%, 7 days) | GH₵1,996.00 | 6 Mar | GH₵1,996.00 | none | due today, so all at booking |
| Standard (30%, 7 days) | GH₵1,996.00 | 8 Mar | GH₵1,996.00 | none | already past, so all at booking |
| Standard (30%, 7 days) | GH₵1,000.01 | 10 Jan | GH₵300.01 (rounded up) | GH₵700.00 | Sat 6 Mar |
| Group stay (50%, 2 days) | GH₵8,451.00 | 10 Jan | GH₵4,225.50 | GH₵4,225.50 | Thu 11 Mar |
| Day trip (100%) | GH₵1,644.00 | 10 Jan | GH₵1,644.00 | none | — |

Ten more, built from the seed prices, are in [Senchi quote worked examples](https://claude.ai/artifact/ModTg18hqwnGciHX6Vy3kv). The unit test `tests/unit/catalogue/quote-examples.test.ts` pins them, so a change that moves a figure fails CI.

## The policies today

| Policy | Deposit | Balance due | Occasions using it |
|---|---|---|---|
| Day trip | 100% | — | Lake day-out, Graduation |
| Standard | 30% | 7 days before | Romantic weekend, Anniversary or birthday, Business trip, A stay at Senchi |
| Team quote | 50% | 7 days before | Team day-out |
| Group stay | 50% | 2 days before arrival | Funeral weekend |
| Partner-run | 100% | — | (for partner-run items) |

Honeymoon, Wellness reset and Diaspora homecoming are still coming soon and have no policy yet.

## How to change a deposit or balance date

The policies live in the repository, in `seeds/policy-presets.json`, not in the back office (a back-office editor is for later). To change one:

1. Ask Claude Code in the Senchi project, for example: "Make the Standard policy a 40% deposit with the balance 10 days before." Claude changes `depositPercent` and `balanceDaysBefore`, and the guest wording under `wording.payment` with them. Claude also updates this page, the worked examples and the test, then opens a pull request.
   - To do it yourself instead: on GitHub, open `seeds/policy-presets.json` on a new branch, click the pencil, edit the two numbers and the sentence, and open a pull request into `develop`.
2. CI's docs guard requires a `docs/` change with any seed change, so add a dated line to `docs/decisions.md` saying what changed and why.
3. Merge into `develop`. Then load it: on GitHub, **Actions** → **Migrate database** → **Run workflow**, on `develop` (and on `master` after the release that carries it). That runs the seed script, which updates the policy in the database by its slug. Without it, the change waits for the next merge that has a database migration.
4. Check: open the planner for an occasion on that policy. The "What happens when you book" line shows the new split.

To move an occasion to a different policy, change its `policyPreset` in `seeds/themes.json` the same way.

**Existing bookings never change.** A booking keeps a copy of the policy it was sold under, so editing a policy affects new quotes and bookings only.

## Receipts after each payment and refund (D101)

When Paystack confirms a payment or a refund, the payer gets a receipt by SMS and email: the amount, how it was paid, the reference, what is paid so far and what is still to pay by when. A refund receipt says which payment it went back to and that it can take a few working days.

- **Who gets it:** the payer who paid (the organiser's email and phone on the booking, or another payer's own). A Ghana mobile number gets it by SMS, and an email address gets it by email as well, so a payer who gave both gets both (D102, D148). WhatsApp takes the SMS's place once the WhatsApp number is approved.
- **Before go-live:** while `NUXT_MESSAGES_LIVE` is off, only super-admins and `NUXT_MESSAGES_ALLOWLIST` get receipts; the rest are held (D88).
- **SMS settings, in Railway:** `NUXT_SMS_PROVIDER=arkesel`, `NUXT_SMS_API_KEY` (from your Arkesel account) and `NUXT_SMS_SENDER_ID` (3–11 letters or digits, registered in Arkesel). Without them SMS receipts are `not_configured`. Allowlist numbers on staging are written +233….
- **Settings, in Railway:** `NUXT_PUBLIC_BRAND_NAME` and `NUXT_APP_NOTIFY_EMAIL` (the sender), `NUXT_PUBLIC_SELLER_NAME` (the seller named; unset, the guest pages name no seller and `/api/health` says `"seller":"missing"`), `NUXT_APP_URL` (the link). If one is missing, no receipt goes out and the booking's record says which. Change them in Railway and restart; no release needed.
- **Check one:** the booking's data, `/api/bookings/<code>?token=…` (the token from the guest's booking link), lists each receipt's channel (email or sms) and status: sent, held, no_address, not_configured or failed. Each channel has its own line, and each send is in the audit log under `messages`, with no address or number.
