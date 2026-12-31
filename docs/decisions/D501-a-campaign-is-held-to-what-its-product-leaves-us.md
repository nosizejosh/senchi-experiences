## 2026-12-31 — D501: A campaign is logged for one product, and held to what that product's own bookings leave us

- **Decision (#1097, epic #1085):** System → **Channel cost** keeps a log of ad campaigns: the channel and the name its links carry, the one product it sells, and the day it started. It is off until somebody switches it on.
- **What a booking may cost to win** is R8's share (25% by default) of what a booking of that product leaves us on average. That is worked out from the product's own bookings, however they came, over 90 days by default.
  - **What a booking leaves us** is what is kept on the whole booking, as R8 has counted it since D432 (`keptOn()`), not the one stop's part. An ad wins a booking, and R8's words are "of what a booking leaves us". So a product usually booked with others is allowed more than its own margin alone would give.
  - **With fewer than 3 bookings (a setting) nobody can say,** and there is no limit yet. The five amounts in cedis R8 keeps for each kind of trip are never used here: the issue asks for no fixed number.
  - **A product whose bookings lose money** may cost nothing to win: any spend is over.
- **What one did cost** is the campaign's spend over 30 days divided by the bookings its links brought, whatever is in them. With none won yet, what is spent already is the least the first can cost. A day nobody entered is missing, never 0 (D432): then nobody can say.
- **R9 is enforced where a campaign is logged:** a product with fewer ratings than the rule asks for (5), from guests who went and not left out, is refused, and the refusal is in the event log. The database refuses the row too.
  - **It can't stop an ad somebody starts in Ads Manager.** What was spent on a campaign nobody logged, or on one after it was logged as ended, is listed on the page as such, and the rule says so.
- **A breach is R8's days in a row** (7): the days are worked out from the entries each time, not read from old answers, so a day entered late puts them right. **A day nobody can say about is neither over nor back inside:** a count that meets one before R8's days gives no answer, so it closes no breach that goes on, and none starts again after an undo.
- **Yesterday is worked out again as soon as ad spend is entered or taken off.** Spend typed each day comes after the morning's run, and the next morning lacks its own day: waiting for the night, the rule could never be tested on it. `cost_to_win` has a part for each running campaign, `over:<id>`, only while something is logged.
- **Channel cost adds to R8, and changes none of it:** its figures by channel, kind of trip and campaign, and the control room's colours, are as they were.
- **Why:** R8 could say that Instagram was dear, and not for what. A cruise that leaves GH₵400 and a lunch that leaves GH₵40 can't have one limit.
- **Builds on:** D430, D431, D432, D446, D449. **Replaces:** nothing.
- **Migration** `channel_cost` adds `ad_campaign` and `ad_spend` (row-level security on, no policy).
