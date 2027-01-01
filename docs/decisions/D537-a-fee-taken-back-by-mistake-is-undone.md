## 2027-01-01 — D537: A fee taken back by mistake can be undone until its payout is sent or paid

- **Decision (#1332):** a sys-admin with two-step sign-in can undo a fee taken back from a scout, with a reason. The fee stands again at its own amount, and the payout and its tax are worked out again at once.
  - **Until the money goes.** While it is on no payout, or on one still to pay: owed, or one whose transfer failed (D504 takes a fee off those too). Once the payout is being sent, or is paid, it says to pay the scout back by hand.
  - **The line goes.** The line that took the fee is deleted, so everything worked out from it is as if it had never been there: the count on the scout's page, R22's cost, the partner's first-booking bonus. It can be taken back again inside its days. Who undid it, when, why and how much stay in the event log.
  - **One business, one fee.** While another fee stands for the business, as when whoever brought it properly has earned it since (D504), this one stays taken back; if that one is wrong, it is taken back first. Once the business was cleared, because it asked or by its age, nothing is left to tell that by, so it can't be undone in the app. Undo isn't offered where it would be refused.
- **Why:** a mistake was paid back by hand, and the scout's page and the cost of a tried experience went on counting it. Keeping the line with a mark on it would mean that every sum and every rule that reads it has to look at the mark as well.
- **Replaces:** D504's "It can't be undone in the app".
