## 2026-12-24 — D295: Taps on Plan it with your group are counted per day and occasion, never with the booking

- **Decision (#320):** when a booked guest taps **Plan it with your group**, the host's count for that occasion and day goes up by one (`group_share_tap`: organisation, day, occasion, number). Nothing says which booking, person, phone or address tapped.
  - **No new public route.** The button already asks the server for the trip card's link with the booking's own signed token; it now sends `tap=1` with that request, and the server counts it. So only someone holding a booked trip's link can add to the count, the link route's own limit (30 a minute an address) applies, and a slow phone makes no extra request. #320 expected a public write route with a rate limit.
  - **A double tap counts once:** a booking adds at most one in 10 seconds (in memory, technical). A count that fails to save never stops the share.
  - **Where it shows:** back office → Reports, under the monthly totals, by month and occasion for the months picked (`GET /api/host/:slug/reports/group-taps`, the host's members). It isn't in the CSV: that file is Finance's, for Money OS, and its columns don't change.
  - **What it doesn't say:** a tap opens sharing; whether the guest then sent it, or how many opened the link, isn't known (the shared link's `utm_campaign=group-plan` says when a visit or booking came from one).
  - A table of its own, with the host's id and RLS for its members, as every tenant table has (D24). Counting starts when this is released; earlier taps weren't kept.
- **Not a rule:** nothing here is a number the business would tune (D267); the 10 seconds only stops a double tap.
- **Why:** #287 asked for taps per theme with no content, to see which occasions bring groups.
- **Replaces:** nothing; adds to D66 and D125.
