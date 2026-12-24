## 2026-12-24 — D290: Paystack can pay partners their share at checkout; partners set their own payout account

- **Decision (#67):** two things, both off until `NUXT_PAYOUTS_ENABLED=true` (D12).

  **1. A partner sets where it is paid.** Its owners and admins, with two-step sign-in, set the mobile money they are paid to under **Your money** (`PUT /api/partner/:slug/payout-details`). A sys-admin can still set it for them on Payouts. Either way:
  - The number and name go to Paystack only. We keep Paystack's transfer recipient code, its **subaccount** code, the network and the last three digits ("MTN ••• 567"). None of the codes reach the browser or the audit log. The partner form in the catalogue no longer shows or changes them: it let a host's admin replace the account with no two-step sign-in.
  - A change the partner makes to an account it already had waits **24 hours** before any money goes to it (System → Payments, 0 to 168 hours), and every owner and admin of the partner is emailed. A stolen login is the likeliest way to steal a payout, and a day is long enough for the real owner to see the email. A first account doesn't wait: there is nothing to redirect.
  - Each change makes a new subaccount. The old one is never re-pointed, so a checkout already open pays the account it was opened with.

  **2. Partners' shares split at checkout.** With **System → Payments → Pay partners their share at checkout** on (off by default), Paystack splits a guest's payment: a flat share to each partner's subaccount, the rest to 82Brands, which bears Paystack's fee. A share goes out only when all of these hold:
  - The payment completes the booking (a full payment or the balance), never a deposit, a group's split shares or a booking on credit.
  - No stop on the booking still waits for an answer or a price. A partner's no refunds the whole booking (D80).
  - The partner would keep 100% if the guest cancelled today, by the terms copied onto the stop (D9: under 7 days by default).
  - No earlier checkout link for that stop could still be paid.

  The share is units × rate less withholding tax (D216). Shares go out in order until the payment, less Paystack's fee, runs out. A balance after a 30% deposit is often less than the partner is due, so the last share is sent in part and the list pays the rest. If Paystack refuses the split, the guest pays without it and the partner is paid from the list: a partner's account never stops a guest paying.

  Everything else is paid from the Monday list, as before (D124).

  **3. The list counts what they already have.** Each share is a `payment_split` row made with the payment. It counts only when Paystack's own record of the payment shows exactly that share. The payout then asks only for what is left, and one covered whole is marked paid ("At checkout"). If the record doesn't show the share, it is **unclear**: money attention is raised, and its payout can't be paid until a sys-admin says what Paystack shows. A share for a booking that was then refunded comes off the partner's next payout, and Josh is told, unless a sys-admin says it came back. So does one that reaches a partner whose payout was already sent. Settling a share and paying a payout take the same lock, so neither misses the other. A booking whose share has gone out can't move to another day.
- **Why:** #67 and the PRD ("Automatic partner payouts by Paystack split, partner self-service page"). Splitting every payment would pay partners weeks before the day, for bookings guests can still cancel with a refund and partners can still refuse, and leave 82Brands to recover it. Waiting until the partner would keep the money anyway leaves two cases to recover, a day stopped by the partner or by the weather, and those come off the next payout.
- **Still to confirm before switching it on in production:**
  - Paystack's documentation doesn't say whether a refund of a split payment is taken from the main balance or from the partner's subaccount, and other sources disagree. Try one in test mode, then ask Paystack. The list handles both ("It came back").
  - It also doesn't show a mobile-money number as a subaccount's settlement account in Ghana. If Paystack refuses it, the partner is still saved and paid from the list.
  - The accountant: withholding is worked out on each share at checkout and again on the payout. If the second is higher, the difference comes off the next payout.
- **Not here:** bank accounts as payout accounts; splitting a group's shares (D178).
- **Also changed:** 82Brands' Home counts payouts due as what is left to pay, not the amount before tax and shares.
- **Replaces:** D124's "a sys-admin registers with Paystack" as the only way to set an account, and "we keep Paystack's recipient code" (now also the subaccount code and three digits).
