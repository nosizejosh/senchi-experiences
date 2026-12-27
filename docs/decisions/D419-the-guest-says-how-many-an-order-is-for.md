## 2026-12-27 — D419: The guest says how many people an order in the flat is for

- **Decision (Josh, 27 Dec 2026, #1012: "we shouldn't be answering this. they should put in the number of people when ordering"):** the app never works out from the booking how many people an in-stay order is for. The guest puts it in.
  - **What asks:** anything whose price or number follows the people. That is a price a person (breakfast), a car, and a group's thing that takes only so many (a boat for up to 8).
  - **What doesn't:** one price whoever comes, such as a cake or a celebration set-up. There is nothing to work out, so nothing is asked.
  - **It starts at one** (or the fewest a price a person allows) and the guest adds the rest. Josh, 27 Dec 2026: everyone sees how many people, so that is fine.
  - **Past what one car takes, another is added and the price changes, and everyone is told.** The guest reads it at once, "One car takes 4, so 5 people need 2 cars: GH₵240", and again on the order before paying. The host and the partner read it in the order they are sent.
  - **The server does the sum** from that number: cars needed, price and places held (D39). It refuses more people than the host's rule for one thing (10 by default).
  - **The host and the guest read it:** "Car back to Accra for 5 people (2 cars)". A partner reads "Car back to Accra (2 cars for 5 people)", as the booking's line has it. A company's invoice has room for "2 cars" only.
- **Why:** a booking's people aren't who is ordering. Two people in one flat, from a group of nine in two, were priced three cars, and their breakfast started at nine.
- **Replaces:** in the build of D309 and D310, that a car or a group's thing was for everyone on the booking, and that a price a person started at everyone on it.
- No migration and no new setting. An order made before this keeps its number and its words.
