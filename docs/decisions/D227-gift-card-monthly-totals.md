## 2026-12-19 — D227: Gift card monthly totals come from the card ledger, each movement in the month it happened
- **Decision (#538, as D170 asked: "Each month: cards sold, spent, refunded back, expired and still held, through Finance's `hub/experiences` (monthly totals only)"):**
  - **System → Gift cards and codes → Gift cards → Monthly totals for Finance** (sys-admins), with a CSV for Money OS. Totals only: never a code, a buyer or a guest.
  - **From the ledger:** every figure comes from `gift_card_entry`, dated by when the movement happened (Accra's month): **sold** (issued sale cards, and how many), **referral rewards** (issued referral cards, kept apart from sales: no money came in), **spent** on trips, **refunded back** onto cards, and **refunded to buyers**.
  - **Taxes in sales:** while cards are taxed at the sale (D215), the taxes inside that month's card sales, so Finance has the card side of what the monthly takings leave out (D225).
  - **Expired:** what was left on cards whose use-by date fell in the month, once that day has passed; a card with no end date never expires. A card extended later by a refund back is counted where its date now falls.
  - **Held at the month's end:** each card's balance from its entries up to then, for cards still valid after the month's last day. The current month's is so far. A month whose movements don't explain its change in what's held is marked "check" for Finance.
- **Why:** D170 promised Finance the card figures, and #62 built only this month's sold, spent and held. Card money is a liability until it is spent or expires, so Finance needs what came in, what went out and what's still owed each month.
- **Replaces:** Nothing; the Gift cards tab's this-month figures stay.
