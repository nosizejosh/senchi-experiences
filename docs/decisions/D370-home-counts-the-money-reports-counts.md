## 2026-12-26 — D370: Home counts the money Reports counts, no Paystack fee on gift card money, and Our margin has what hosts are charged

- **Decision:**
  - **No Paystack fee on what a gift card pays** (#802). The monthly totals take gift card payments out of the fee, as they do bank transfers (D319). They stay in Takings.
  - **The fee on a card's own sale is in the gift cards' monthly totals** (Josh, 26 Dec 2026, #802): a new last column, **Paystack fees (est.)**, on the cards sold that month at the fee then in force. A refund to the buyer doesn't bring it back. Reports stays about trips. Finance adds the two for the whole fee.
  - **One new figure in Reports,** "Of it, by gift card", so the fee can be checked against Takings. Both new columns are last in their CSVs (`by_gift_card_ghs`, `paystack_fees_est_ghs`), so a sheet that reads the earlier ones by position still reads them.
  - **Home's Money collected is Reports' Takings,** on a host's Home and on 82Brands' (#802): payments confirmed, and companies' bank transfers by the day they reached the account. 82Brands' margin on a booking counts from its first money in, by either, so a trip paid only by bank has one.
  - **Our margin counts what hosts are charged** (#807): the commission on a host's own stops, by the stop's day once it is on a payout, and a subscription in the month it is for, on that month's last day. Over whole months both are Reports' figures. The card names them only when they are above 0, which is from when 82Brands sets one (D329).
- **Why:** a GH₵1,000 card spend showed GH₵19.50 of fee Paystack never took then, while its fee on the sale showed nowhere; Home and Reports gave two figures for one month; and Our margin left out what D329 lets 82Brands earn.
- **Replaces:** in D319, that the fee is on takings less bank transfers only; in D188, that Home counts Paystack's money only and the margin partners' stops only.
- **Needs Finance before the next CSV goes into Money OS** (#802 asks for its agreement): that the fee on a card's sale is in the cards' totals and not in Reports, so the whole fee is the two added.
- **For Finance and Money OS:** past months change where a gift card was spent (the fee is lower, Kept higher). The site takes no real bookings yet, so none is in Money OS. Nothing is written there from here; `hub/experiences` can take the two new figures.
