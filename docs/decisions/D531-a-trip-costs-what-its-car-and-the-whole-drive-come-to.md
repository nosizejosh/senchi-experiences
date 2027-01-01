## 2027-01-01 — D531: A trip costs what its car's own price and the whole drive come to

- **Decision (Josh, 1 January 2027, #1121; canvas "Rides: the price, and which car"):** a trip between two places is priced from each car's one way of pricing (D528), not from a price for each kind of vehicle.
  - **Once for all of an owner's cars,** on **What a trip costs**: the town they start from, how far they go by road (to the pick-up and to where the trip ends), and what the guest pays while the car is empty, on the way to them and on the way home: nothing, half or all of the car's own kilometre.
  - **By distance:** the kilometres with the guest and the empty ones, never under the least for a trip. **On a meter:** the start, once, then the same.
  - **A fixed price for a route wins, one way.** It has the empty kilometres in it. **There and back goes by the kilometre:** each way's fixed price would charge for a drive home that never happens. It counts within 5 km of each end (a setting), and is given for each sort of car (its type and seats).
  - **Waiting** is an hour's price on the car itself. A car without one doesn't wait.
  - **By the day,** a trip costs the day: the inside price when both ends are in the car's area, the outside price when either isn't, no price where that day was left empty, and the driver always in it while guests may not drive. How far the owner goes counts; empty kilometres and fixed prices don't.
  - **It is a price, so it is changed as one** (D292, D326): a partner's waits for 82Brands while guests pay the old one; a host's own asks for two-step sign-in and a reason.
  - **What an owner types is what it is paid,** whatever the agreement says of its other products. Our markup and Paystack's fee go on top (D35).
  - **A company's agreed price for the product (D256)** counts for a trip it still covers: what the owner is paid, the fee and the taxes (D223's floor). A longer trip costs its own price.
- **How good the distance is:** our own estimate (D182) to start, and OpenStreetMap once it is chosen in System → Planner. Never Google or Mapbox, whatever answers what a guest types: a booking keeps the road it was priced by, and their terms don't let it. Josh picks OpenStreetMap through Geoapify before the first ride is sold, once he has run the comparison with a key (`docs/code/79-places.md`).
- **The request says only which places and how long to wait.** The server finds them, measures, prices, and keeps it all on the booking's line (`booking_line.trip`). A moved booking is priced again by the road it keeps, and never measured again.
- **Off.** `sellTrips` (System → Cars for hire) is No until one car can't be sold to two guests at once (#1122), and the lawyer and the insurer have answered (#1124). Off, no product priced by the trip goes on sale and no new trip gets a price; a booking already made can be moved.
- **Why:** a car drives further than its guest does, and an owner who can't charge for that turns the trip down or hides it in the price of every other.
- **Replaces:** #1121's price for each kind of vehicle. Builds on D35, D256, D467, D527 and D528.
- **Migration:** `ride_terms`, `product.trip_priced`, `booking_line.trip`, and a check that a price by the day has no waiting in it.
