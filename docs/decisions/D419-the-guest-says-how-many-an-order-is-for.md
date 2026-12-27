## 2026-12-27 — D419: The guest says how many people an order in the flat is for

- **Decision (Josh, 27 Dec 2026, #1012: "we shouldn't be answering this. they should put in the number of people when ordering"):** the app never works out from the booking how many people an in-stay order is for. The guest puts it in.
  - **What asks:** anything whose price or number follows the people. That is a price a person (breakfast), a car, and a group's thing that takes only so many (a boat for up to 8).
  - **What doesn't:** one price whoever comes, such as a cake or a celebration set-up. There is nothing to work out, so nothing is asked.
  - **It starts at one** (or the fewest a price a person allows) and the guest adds the rest. Josh, 27 Dec 2026: everyone sees how many people, so that is fine.
  - **They choose how they travel** (Josh, 27 Dec 2026: "there are 6 seater cars and more … they can opt for 2 cars with fewer people in each or they can opt for a bigger car or a mini bus or bus depending on number"). A ride is one line on the menu, "Ride back to Accra". Every vehicle the host has for it is listed, with what that many people come to: "2 cars, up to 3 in each GH₵2,400", "Big car, takes 6 GH₵1,600", "Minibus, takes 14 GH₵2,800". One without enough free says so.
  - **The lowest price is picked until they pick.** Their own choice then stays as people are added, while there are enough of it; past that, the lowest price that fits is picked again. All the prices stay in view. (Claude's, for Josh to check.)
  - **Each vehicle is a product of its own,** with its own price, places, partner and max guests. The host marks it a car, big car, minibus or bus, and gives the vehicles for one ride the same ride name. So prices, places held, payouts and rate cards work as they did.
  - **With one vehicle, another of it is added** past what it takes, and the page says so with the price. Everyone is told: the guest at once and again on the order; the host and the partner in the order they are sent.
  - **Never moved to another day or time without their say.** A vehicle that keeps the day and time they had is picked before a cheaper one that doesn't run then. If none does, the page says so and asks them to choose again. A vehicle that sells out while the page is open is replaced the same way, with its price.
  - **A ride can be for as many as its biggest vehicle takes,** past the host's most for one thing: with a bus for 30, two big cars for 11 are fine.
  - **The server does the sum** from that number: cars needed, price and places held (D39). It refuses more people than the host's rule for one thing (10 by default).
  - **The host and the guest read it:** "Car back to Accra for 5 people (2 cars)". A partner reads "Car back to Accra (2 cars for 5 people)", as the booking's line has it. A company's invoice has room for "2 cars" only.
- **Why:** a booking's people aren't who is ordering. Two people in one flat, from a group of nine in two, were priced three cars, and their breakfast started at nine.
- **Replaces:** in the build of D309 and D310, that a car or a group's thing was for everyone on the booking, and that a price a person started at everyone on it.
- **Not here:** the planner's transfers and airport pick-ups still have one size of car each (#1083).
- Migration 0128 adds `product.vehicle` and `product.ride`, both empty for every product there is. No new setting. An order made before this keeps its number and its words.
