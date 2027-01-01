# Senchi test plan: rides

Cars for hire: an owner's list, prices and papers, 82Brands' yes, and a ride sold from the list (#1118). On staging or the production build.

## 0. Test data

- **The owner:** an owner or admin of a partner whose type is Transport, on a phone.
- **82Brands:** a sys-admin with two-step sign-in on.
- Two photos that can stand for an insurance paper and a roadworthy certificate. Use no real one.
- Plates nobody has: `GT 5512-20`, `GT 5513-20`, `GR 3350-AD`.

## A. An owner's cars

### A1. Add a car, priced by the day · 5 min · backoffice
**Steps:**
1. As the owner, open **Your cars** → **Add a car**. Tap **Next: its price** with nothing filled in.
2. Choose **Minibus**, 14 seats, Toyota, Hiace, 2018, White, `GT 5512-20`. Tap **Next: its price**.
3. Leave **By the day**. Choose Accra, type `1500` and `2200`, then **Optional**, and `200`.
4. Tap **Save this car**.

**Expected:** 1: make, model, year, colour and plate each say what is missing. 3: "The guest pays for fuel." and **What you'd be paid**: a day in Accra with no driver GH₵1,500, the same with a driver GH₵1,700, a day outside it with no driver GH₵2,200. 4: the car's own page, "Needs its insurance".

### A2. Each way of pricing has its own form · 3 min · backoffice
**Steps:**
1. On that car, choose **By distance**. Type `12` and `250`.
2. Choose **On a meter**. Type `20`, then `10`.
3. Choose **By the day** again, and don't save.

**Expected:** 1: only **A kilometre** and **Least for a trip**; a 60 km trip pays GH₵720 and a 10 km trip GH₵250; "Fuel is in the price." 2: only **The meter starts at** and **Then, a kilometre**; a 60 km trip pays GH₵620. 3: the area and its two prices are back.

### A3. The same plate twice · 2 min · backoffice
**Steps:** Add another car with the plate `gt-5512-20`.

**Expected:** It isn't saved: that plate is already on your list.

### A4. Two alike are one choice · 3 min · backoffice
**Steps:** On the first car's page go back, tap **Add a car** and make a car exactly like it with the plate `GT 5513-20` and the same price. Open **Your cars**.

**Expected:** One choice, "Minibus, 14 seats", with two dotted minibuses in their bays and "None can go".

### A5. A team member only reads · 2 min · backoffice
**Steps:** Sign in as a member (not an owner or admin) of the same partner. Open **Your cars** and one car.

**Expected:** The list and the car are there; there is no **Add a car**, no **Save** and nothing can be changed.

## B. Papers and 82Brands' yes

### B1. Send the papers · 4 min · backoffice
**Steps:** On `GT 5512-20` tap **Add the insurance**, choose the first photo, type a day a year from now, **Send it**. Do the same for the roadworthy certificate.

**Expected:** Each says "It is with 82Brands to check", and the car "Insurance: being checked".

### B2. A paper that has run out · 1 min · backoffice
**Steps:** Add another insurance with yesterday's date.

**Expected:** Not sent: "That day has passed. Add the new one."

### B3. Say yes · 4 min · sysadmin
**Steps:** System → **Cars for hire**. Under the owner, read the new cars and tap **Say yes to all 2**. Open each paper, then **It's good**.

**Expected:** The cars leave **New cars**, each paper leaves **Papers to check**, and the owner's page says "On the road" for `GT 5512-20` and "Needs its insurance" for the other. The owner gets an email with no plate in it.

### B4. Send a paper back · 2 min · sysadmin
**Steps:** As the owner send an insurance for `GT 5513-20`. As 82Brands tap **Send it back**, type `The photo is cut off`, **Send it back**.

**Expected:** The car's page says "82Brands sent it back: The photo is cut off", with **Add the insurance**.

### B5. A new price waits · 4 min · sysadmin
**Steps:**
1. As the owner change `GT 5512-20` to GH₵1,800 a day in Accra and save.
2. As 82Brands, under **Changes to a car's type, seats or price**, type `Diesel went up` and **Take the change**.

**Expected:** 1: "Sent to 82Brands for a yes"; **Your cars** still says GH₵1,500 and "A change is waiting for 82Brands". 2: GH₵1,800 on the owner's page, with who and why under **How it has changed**.

### B6. A new plate · 4 min · sysadmin
**Steps:** As the owner change the plate of `GT 5512-20` to `GR 3350-AD`. Read what the page says, and save. As 82Brands open System → **Cars for hire** and tap **It's good** on each of its papers.

**Expected:** Before saving, "With a new number plate, 82Brands reads this car's papers again." After it, the car says "Insurance: being checked" and can't go. Once both papers are read it says "On the road".

### B7. Only without a driver · 3 min · sysadmin
**Steps:** As the owner set a car's driver to **Never** and save. As 82Brands take the change.

**Expected:** The car says "Not hired without a driver yet" and is dotted in the yard.

## C. A ride sold from the list

### C1. As many places as cars · 5 min · backoffice
**Steps:** As the host, on a transfer priced by the car from that partner: Vehicle **Minibus**, Max guests 14, tick **As many as … has on its list of cars**, **Save and publish**. Open the ride again.

**Expected:** It publishes. The tick then says how many can go today, and its days show that many places. Under **Closed dates and changes** a day can be closed, and has no box for places.

### C2. Off the road, off sale · 4 min · backoffice
**Steps:** As the owner turn off **On the road** for every car that can go. As the host open the ride. Then turn one on again.

**Expected:** The ride is off sale and says no car on the owner's list can go. After one is on again it stays off sale until you publish it.

## D. 82Brands' lists

### D1. Areas of a country · 3 min · sysadmin
**Steps:** System → Cars for hire → **Areas**. Take Accra off and save with a reason. Undo. Add the city `Ho` and save with a reason.

**Expected:** Accra is refused while a car is priced by it: "Still used by a car: Accra. Its owner picks another first." Ho is in the owner's **Which area?** list afterwards.
