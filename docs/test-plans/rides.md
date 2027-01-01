# Senchi test plan: rides

Cars for hire: an owner's list, prices and papers, 82Brands' yes, a ride sold from the list (#1118), and what a trip costs (#1121). On staging or the production build.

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
1. On that car, choose **By distance**. Type `12` and `250`, and `50` for **An hour of waiting**.
2. Choose **On a meter**. Type `20`, then `10`.
3. Choose **By the day** again, and don't save.

**Expected:** 1: only **A kilometre**, **Least for a trip** and **An hour of waiting**; a 60 km trip pays GH₵720, a 10 km trip GH₵250, and 60 km with 3 hours' wait and back GH₵1,590; "Fuel is in the price." 2: only **The meter starts at** and **Then, a kilometre**; a 60 km trip pays GH₵620. 3: the area and its two prices are back.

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

## G. What a trip costs

The owner needs one car, 4 seats, priced by distance at `9` a kilometre, `150` at least and `40` an hour of waiting.

### G1. The first time · 4 min · backoffice
**Steps:**
1. As the owner open **Your cars** → **What a trip costs**. Choose **Tema**, then **Next: how far you go**.
2. Leave 200 km, **Nothing** on the way to them and **Half** on the way home. Under **Try a trip** leave Kotoka airport to Akosombo.
3. Tap **Save, and ask 82Brands**.

**Expected:** 2: the drive goes Tema, Kotoka airport, Akosombo, Tema: 24 km empty at GH₵0, 105 km with the guest at GH₵942, 91 km home at GH₵410. "You'd be paid" GH₵1,352. 3: "Waiting for 82Brands", and trips have no price until then.

### G2. Change what is above the drive · 2 min · backoffice
**Steps:** Choose **All of it** on the way to them. Put it back to **Nothing**. Turn on **It waits, and brings them back** with 3 hours. Then choose **Kumasi** in **To**.

**Expected:** The first leg becomes GH₵212 and the sum GH₵1,563. Waiting adds "3 hours waiting" at GH₵120 and the sum is GH₵2,110. Kumasi: "Guests won't be offered this", with how far it is and your 200 km.

### G3. Say yes · 2 min · sysadmin
**Steps:** System → **Cars for hire**. Read "what its trips cost" and tap **Say yes**.

**Expected:** Each answer is on a line of its own. It leaves the page, and the owner gets an email.

### G4. A fixed price · 5 min · sysadmin
**Steps:**
1. As the owner tap **Add a route**: Kotoka airport, Akosombo, the same price both ways, `1300`. **Keep this route**, then **Save, and ask 82Brands**.
2. As 82Brands try **Say yes** with no reason, then type `Agreed by phone` and say yes.
3. As the owner look at **Try a trip** again, one way, then waiting 3 hours.

**Expected:** 1: the drive's sum is GH₵1,300 at once on this page. 2: **Say yes** can't be tapped until there is a reason. 3: one way, "Your fixed price for this route. By the kilometre it's GH₵1,352."; waiting, GH₵2,110 and "a fixed price is for one way".

### G5. Turned down · 2 min · sysadmin
**Steps:** As the owner change how far they go to 150 and save. As 82Brands type `Keep 200 for now` and tap **Don't take it**.

**Expected:** The owner's page says "82Brands couldn't take your last change" with the note, and 200 km stands.

## H. A ride priced by the trip

### H1. It stays off sale · 4 min · sysadmin
**Steps:** As the host, on a transfer priced by the car from that owner, Max guests 4 and **As many as … has on its list of cars** ticked, tick **Priced by the trip** and tap **Save and publish**.

**Expected:** Not published: "Selling rides by the trip is off in System → Cars for hire". Its own rate is GH₵150, the least for a trip.

### H2. Nor can one already on sale turn to it · 3 min · sysadmin
**Steps:** As the host, take **Priced by the trip** off the same transfer, give it a rate of GH₵500 and publish it. Then tick **Priced by the trip** again and save, with a reason if it asks.

**Expected:** Not saved: "Selling rides by the trip is off in System → Cars for hire". Guests still pay the price it had.
