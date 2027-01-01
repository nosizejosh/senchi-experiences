## 2027-01-01 — D527: A car is a record of whoever runs it, and like cars are one choice

- **Decision (#1118):** `vehicle` is one car, minibus or bus, owned by the host or partner that runs it. Its papers are `vehicle_paper`, each with the last day it is good for.
  - **Like cars are one choice.** The same type, seats and price are one thing a guest picks, with as many free as there are such cars that can go that day (D419 said a product is a vehicle; now a product can count the real ones). A ride ticked **As many as … has on its list of cars** has its places written from that count, at every change and each night, and comes off sale when none can go. It never goes back on sale by itself.
  - **A car can go** when it is on the road, priced, has 82Brands' yes, and every paper it needs is checked and in date, its last day included (D166). The papers are insurance and the DVLA roadworthy certificate; each can be switched off in System → Cars for hire.
  - **82Brands' yes.** A partner's new car waits for a sys-admin with two-step sign-in. So does a later change to its type, seats or price: guests see the old one until then, and its owner reads why one was turned down (as D292 and D326). Everything else the owner changes alone. A host's own car needs no yes, but a change to what guests are sold asks the host for two-step sign-in and a reason.
  - **Seats are for guests.** The driver's is never counted.
  - **The plate is its owner's and 82Brands'.** It is in no guest page, public route, address, email, tab name or log. A guest sees it on the day (D205), which #1123 builds.
  - **A car is never deleted.** Taken off the list, it is kept for its past trips, and its plate can be used again.
  - The types of vehicle are 82Brands' list (the setting `fleet.types`), each drawn as one of the four shapes guests know (D419).
- **Why:** an owner with six Hiaces sells "a minibus, six free", not six listings, and nobody should be sent a car whose insurance ran out last week.
- **Replaces:** nothing; adds to D419 (a product may follow real cars) and D166 (the same rule for a car's papers).
- **Migration:** `vehicle`, `vehicle_paper`, `product.from_fleet`.
