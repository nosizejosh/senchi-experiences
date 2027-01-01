## 2027-01-01 — D533: The owner says which car goes, and the guest gets its plate two hours before

- **Decision (Josh, 1 January 2027, #1123; canvas "Rides: the price, and which car"):** for each booked ride whose owner keeps a list of cars, its owner picks the car and who drives it, on the phone.
  - **Only what can go then.** A car is out from leaving its base until it is back there, by the ride's own roads, and 30 minutes more; two hours are counted where no road was measured, and the whole day for a day's hire or a ride with no time. It isn't offered for another ride in that time, nor is its driver, and the server refuses both. Neither is a car off the road or without its papers.
  - **A bigger car goes for the same price.** A smaller one is D534.
  - **The guest sees the car, its colour and the driver's first name** on their booking as soon as it is chosen. The number plate and the driver's phone number show from two hours before the pick-up to two hours after it, D205's own window, and the server leaves them out of everything before.
  - **One message, at two hours before,** in place of the one the evening before (D474): the plate, the name and the number, for every car of the ride. Chosen later than that, it goes at once. This holds for a driver typed by a partner or by whoever is on duty too.
  - **Not chosen by 18:00 the evening before:** its owner is asked, every hour and three times at most, and at 20:00 the ride's host is told. Both are playbooks of R27 (`cars-chase`, `cars-host`), off until switched on, with R27's own times.
- **A car that can't go any more isn't sent to the guest.** Off the road on the morning, a paper that ran out, or on another ride since one moved: the page stops showing it, its owner is emailed when the guest's message was due, and R27 counts the ride as having no driver.
- **A choice is for one day.** A ride that moves needs its car chosen again, and nobody is told of the car it had.
- **A ride sold from the list takes a car from the list.** Its owner can't type another one in. Whoever is on duty still can, for the day something else has to come.
- **"Guests see their driver's own number"** (System → Reminders, D475) is about drivers somebody typed in. A car chosen from a list always shows its plate and number in the window: Josh's rule is the window.
- **R27 now asks two things:** that somebody is named by 08:00, which settles it until two hours before, and that the guest was sent the details then.
- **What is kept:** who drove and their number go after 30 days, as a typed driver's do (`driverDays`). Which car went stays with the car.
- **Why:** a guest at the roadside needs the plate and a number, and nobody needs them three days ahead: a car changes, and a number sent early is a number to lose.
- **Changes:** D474's "18:00 the day before, or at once for today and tomorrow", and R27's meaning. Builds on D205, D431, D475, D527 and D531.
- **Settings** (Trip days): the minutes between two rides (30), and how long a ride is taken to be where nobody measured it (120).
- **Migration:** `ride_car`. Read and written by the server alone.
