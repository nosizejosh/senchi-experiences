## 2026-12-28 — D432: Fixed costs, cash and ad spend are entered by a person, and what nobody entered is missing, never 0

- **Decision (#1091, D431):** the money rules need three things the app can't know. A sys-admin enters them in **System → Costs and cash**, typed or from a CSV, in the table `rule_entry`:
  - **Fixed costs** by month, on six lines: people, scouts, marketing (besides ads), tools, legal, one-offs.
  - **Cash** by day: the bank's balance and Paystack's.
  - **Ad spend** by day, channel and campaign, under the names the links carry, so it can be set against the bookings those links brought (#275).
- **Missing is never 0.** A month counts once every line has an amount, 0 where there was none. A campaign's days are asked for from its first entry; one entered as 0 says it stopped, and the days after it are known to be 0 until an amount comes again. A 0 with no campaign stops the whole channel. **A channel nobody ever entered can't be asked for:** the rules take it that no ads run, and the page says so.
- **Cash is the bank and Paystack on one day.** Two days are never added up: money moving from Paystack to the bank in between would count twice. The latest day with both counts for 7 days, a setting (1 to 31) in System → Rules, How the rules work. Until then the measure says what it waits for, and the page lists what is missing. The control room (#1088) reads the same list, `missingEntries()`.
- **Nothing is rewritten.** A correction ends the old amount and adds the new one, with who and when. A page left open sends only what was typed over, and is refused (409) if someone changed that line meanwhile. Taking one off makes it missing again. Each night's run then puts the days it touches right.
- **A CSV is checked first,** and each row that can't be read is named by its line and why. Only the rows that can be read are saved. Nothing is guessed: `1.234,50` is refused, not read as 1.23.
- **What the rules now work out:**
  - R2: the last three whole months' costs over what was kept in them.
  - R3: cash, less R3's share of last month's guest spend, in months of the last three months' average cost.
  - R8: over 30 days, each channel's spend over the bookings it brought, as money and as a share of what was kept on them, for each kind of trip, and for each campaign by its own bookings. Bookings count from the day the channel's spend was first entered. A campaign's spend goes to its own bookings; what no booking names goes to all the channel's.
  - R30: months above break-even in a row, and the guest spend a month needs to break even at the last three months' own rates. R31: how many months were above it, and the reserve. **Break-even is fixed costs and ads together.** A month with a figure missing is neither above nor below: the run says what it waits for, unless it is long enough already, and so does R31 while no month is known to be above.
- **For Josh to decide:** ads aren't a fixed cost here, so R2 and R3 leave them out, while break-even counts them. If the plan's marketing line was meant to hold ads, R2 and R3 should count them too: one line in `costsOf()`. What ads cost is what a person types; reading it from Meta is another issue.
- **Who:** sys-admins only, on the server; two-step sign-in isn't asked, as nothing here pays, promises or changes a limit. The event log says how many amounts were entered and by whom, never an amount. These are 82Brands' own figures, not the Senchi build's.
- **Why:** three rules had limits and nothing to hold against them, and a month nobody typed in would have looked like a month that cost nothing.
- **Extends:** D431. **Replaces:** nothing.
- **Migration 0141** adds the table, row-level security on, no policy.
