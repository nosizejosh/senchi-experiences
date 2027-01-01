## 2027-01-01 — D534: A smaller car goes only if the guest says yes, and they pay less

- **Decision (Josh, 1 January 2027, #1123; canvas screen 11, and his yes to both rules):** an owner who can't send the car that was booked may offer a smaller one. The guest is asked, and nothing changes until they say yes.
  - **Smaller** is fewer seats, or a smaller sort of vehicle with as many. One that hasn't a seat for everyone is never offered.
  - **The guest pays what the ride costs in the smaller car.** The server works it out with the sum that priced the booking: the same trip, markup and fees. The difference is theirs, and never less than nothing. Of an offer code's price they get the part they paid, and a second smaller car gives back only what is new. Their booking's own price stays as it was; the difference is a refund.
  - **The owner is paid that car's price** from the yes on, and never more than before.
  - **A person approves each refund.** The yes puts it in System → Approvals, asked for as whoever sent the smaller car, so that person can't approve it. Nothing is sent by itself. If somebody declines it, or it can't be asked for, the team is told: the guest was promised it.
  - **The question is open until 18:00 the evening before** (R27's own time). No answer is a no: the car that was booked stays, and its owner sends one like it.
  - **No question** where we can't work out the price in the smaller car, where the guest hasn't paid enough yet for the difference to go back, or where a company pays for the ride on its account: that is an invoice, so the page says to ring us.
- **The owner sees both amounts before asking.** If they have changed when it is sent, it is shown again and not sent.
- **How the guest is asked:** on their booking page, with a message on the template for news about a trip (`trip_news`), which Meta has already. The owner is emailed the answer.
- **Why:** sending a smaller car without a word is how an operator loses a guest, and asking without money back is asking for a favour.
- **Replaces:** nothing. Builds on D35, D451, D476, D531 and D533.
- No migration of its own (`ride_car` is D533's).
