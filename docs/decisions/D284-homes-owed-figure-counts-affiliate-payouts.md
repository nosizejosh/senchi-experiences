## 2026-12-24 — D284: A partner Home's owed figure counts its affiliate payouts, and earnings paid by hand show as paid

- **Decision (#648, D169, D228):**
  - **Home's "Owed to you, not paid yet"** adds a partner's open affiliate payouts to its partner payouts, each less withholding tax (D216), and says how much is which when there are both kinds ("GH₵600 for your stops, GH₵75 as an affiliate"). It counts payouts only: affiliate earnings not on a payout yet may still wait for the smallest monthly payout (D228), so they stay on Your money as "more earned". **Your money** keeps the two sides apart, as D228 has it.
  - **Your money → Paid as an affiliate** also lists earnings a sys-admin marked paid by hand in System (this month's, D228): the date, what was sent, the tax held back, how many bookings and the reference, marked **Paid by hand, not on a payout**. One row per payment.
- **Why:** Home asks "what am I owed?", and leaving out an affiliate payout already on the list gives a partner the wrong answer. An earning paid by hand had left "more earned" and appeared nowhere, so the page could say no affiliate payouts were paid after the money had arrived.
- **Replaces:** Home's figure as partner payouts only (D169). No schema change; nothing about who pays or when changes.
