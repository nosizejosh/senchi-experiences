## 2026-12-31 — D509: R24 counts the days a tip waits, R25 each spotter's bad ones

- **Decision (#1110):** both have a measure from today, worked out each night like the others (D431).
  - **R24, `tip_verdict_days`:** the longest any tip had waited by the end of the day. Beside it, the longest any answer took in the last 30 days. Days are whole days, in Ghana's time.
  - **R25, `tip_bad_share`:** for each spotter, the tips we knew, that weren't there or that were their own business, over those answered. The worst is the rule's figure. Beside it, what each was given in the month so far.
  - **With no tip waiting, or none answered, there is no figure,** and so no colour: a day without tips isn't a good score.
- **R25 is built, not only measured:** a spotter over the share is given nothing until they are under it. R24 is measured. A late tip goes to the top of System → Tips, and nobody is written to by itself.
- **Their own business counts as a bad tip** for the share, since it is there to stop people being paid for telling us of themselves. The place still goes in the atlas.
- **Nobody's number is in either.** A spotter is an id, and the control room shows the name they gave us to use or the last three digits.
- **Why:** the first answer moves a share a long way (one bad of two is half), and that is meant: rewards wait, they aren't lost.
- **Builds on:** D430, D431, D446.
