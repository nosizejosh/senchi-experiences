## 2026-12-27 — D440: Time to quote runs from when they asked to the first quote sent

- **Decision (#1095, the measure for R14):** a request or a quote is linked to its lead, one lead at most, and the link keeps two times.
  - **Asked:** when the booking was made, or earlier when they rang or wrote first and a person says so. Never later than the booking, so a wait can't be made to look shorter.
  - **Quoted:** the first quote. The booking keeps only the last one's time, so a quote sent again before we looked is read from the event log (D402).
  - **A quote that goes out moves its lead to Quoted** when it is found, approached or talking. Once someone has chosen its stage, only a quote sent after that moves it, so taking a quote off and linking it again undoes nothing. A setting turns this off.
  - **What is shown** is the middle time over the last 90 days by default (a setting), with the slowest beside it, and the longest anyone is waiting now. A request that ended without a quote is in none of them.
  - **Only linked requests count.** A guest's own quote request is still Today's (D104).
- **The limits themselves** (24 hours, and 7 days for R13) are the rulebook's (#1086); the pipeline only measures.
- **Why:** an average hides one quote that took a week, and a time counted from the last quote gets longer each time a price is improved.
- **Builds on:** D81, D402.
