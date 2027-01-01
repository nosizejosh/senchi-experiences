# Senchi test plan: rides

Cars for hire: an owner's list, prices and papers, 82Brands' yes, a ride sold from the list (#1118), what a trip costs (#1121), and which car is coming (#1123). On staging or the production build.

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

## E. A spreadsheet of cars

### E1. Twenty cars in under five minutes · 10 min · backoffice
**Steps:**
1. As an owner with no cars, on a laptop, have a list of 20 cars in Excel or Google Sheets with your own column names: one row with seats `14+1`, one year `2109`, one row whose How many is `3`, one price `call`, and a column of drivers' phone numbers.
2. Start a stopwatch. **Upload a spreadsheet**, choose it, look down **Do these match?** and tap **Check the … cars**.
3. Save the ready ones, put the others right, and save them. Stop the watch and write the time in your report.

**Expected:** 2: the phone column is **Leave it out** and says "Not read". 3: each bad cell is red with its reason: "Guests only, not the driver" with **Use 14**, "That year hasn't come yet", "The file says 3 of these. Type this one's plate" twice, and "An amount in cedis". All 20 are on the list in under five minutes.

### E2. Upload it again · 5 min · backoffice
**Steps:** On a laptop, **Get our sheet**. In it, change one car's colour and another's day price, add one car, take one out. Upload it.

**Expected:** "2 change" with the old words struck through beside the new, "1 is new" with its type, seats, price and driver, the rest "are the same", and "1 isn't in your file. It stays as it is". After saving there is one more car and none twice.

### E3. A new number plate · 3 min · backoffice
**Steps:** In the sheet from E2, change a car's plate to one that isn't on the list. Upload it and tap **Same car, new plate**.

**Expected:** "It looks like your …, which isn't in this file." After saving, the same car has the new plate, and the list is no longer.

### E4. Our sheet and back · 3 min · backoffice
**Steps:** **Get our sheet**, open it in Excel or Google Sheets, save it without a change, and upload it.

**Expected:** It has every car. "Every car in it is as it is on your list."

### E5. Type and paste · 5 min · backoffice
**Steps:** On a laptop, change a colour in the sheet and press Enter. Copy two rows without headings from Excel (type, seats, make, model, year, colour, plate), the second with no plate, and paste them in the last row's first cell. Save.

**Expected:** Enter goes down to the next car's colour. "Row … needs its number plate before it saves". The changed car and the first new one are saved; the second is still there.

### E6. One price for several · 3 min · backoffice
**Steps:** **Prices**, pick three cars, **By distance**, `8` and `120`, save.

**Expected:** All three say "GH₵8 a kilometre, GH₵120 at least". Cars 82Brands has said yes to say "A change is waiting for 82Brands" and keep their old price.

### E7. Not a spreadsheet · 2 min · backoffice
**Steps:** Upload a photo, then a file over 2 MB.

**Expected:** "Choose an .xlsx or .csv file…", then "That file is over 2 MB. Save only the sheet with your cars."

### E8. On a phone · 5 min · backoffice
**Steps:** On a phone, **Your cars** → **Upload a spreadsheet** with two or three cars, one of them with seats `14+1`.

**Expected:** The same two looks, one under the other, nothing wider than the screen. Only the cells that are wrong are shown to fill in.

### E9. Nothing typed is lost · 5 min · backoffice
**Steps:**
1. On a laptop, change a colour in the sheet and don't save. Copy a few rows with their headings from Excel and paste them in the last row.
2. Tap the arrow beside **Your cars** to go back.
3. Turn off your Wi-Fi, tap **Save 1 car**, then turn it on and save again.

**Expected:** 1: **Do these match?** opens. 2: the colour you typed is still there. 3: "Not saved", and it is still there; then "1 car saved".

### E10. A file that leaves things out · 5 min · backoffice
**Steps:** Upload a .csv with the headings `Plate, Type, Seats, Make, Model, Year, Colour, Day rate, Weekly rate` and two cars, one with the day rate `700,00`. Tap **Check the 2 cars** before you answer anything.

**Expected:** **Weekly rate** is **Leave it out**. It asks which area the day prices are for and whether they come with a driver. Then the first car is under "1 is new" with its price, and the other says "An amount in cedis".

## F. Car owners sign up

Test data: sign-up is open on the test site, and a sys-admin has set **People with cars may apply to hire them out** to Yes in System → Cars for hire, with a reason. Use a phone for F1 to F3.

### F1. Apply on a phone · 10 min · guest
**Steps:**
1. Sign up at `/signup` with a new email, and open your application. Choose **Cars for hire**.
2. Type only your name, then close the browser. Open it again, sign in and go back to **Your application**.
3. Tap **Now your cars** with the rest empty, then fill it in.

**Expected:** 1: the form changes to your name, number, where you keep your cars, your area, how far you go and whether the business is registered. 2: your name is there. 3: each empty answer says what it needs; once filled in, **Your cars** opens.

### F2. Your cars, and sending it · 10 min · guest
**Steps:**
1. Tap **Add a car** and add one with its price. Then **Upload a list** with two more, one of them with no price.
2. Tap **See what's left**.
3. Give the last car its price. Tap **Send to 82Brands** without ticking the box, then tick it and send.

**Expected:** 1: three cars, and the one with no price says "needs its price". 2: "1 thing before you send it", "1 of your cars needs a price." and "0 of 6 in" for papers. 3: "Tick this before you send it.", then "82Brands is reading it" with the number you gave.

### F3. While it is being read · 5 min · guest
**Steps:** Tap **Add papers**, open a car and add its insurance. Then try to change its colour.

**Expected:** The paper is in and "being checked". The car's answers can't be changed.

### F4. 82Brands says yes · 10 min · sysadmin
**Steps:**
1. In System → Organisations, find the application.
2. Tap **Approve**, tick the three checks and approve.
3. In System → Cars for hire, check the paper, and the roadworthy certificate once it is added.

**Expected:** 1: who they are, each car and its price, and the papers, on one screen. 2: needs two-step sign-in; they are now a partner, with 82Brands and no other. 3: that car says **On the road**; the others need their papers.

### F5. Nothing says host · 5 min · guest
**Steps:** As the car owner, now approved, open Home, **Your cars**, **Trips**, **Your money** and **Settings → Organizations**.

**Expected:** Home says "You're a partner. Start here" with your cars' papers first, and what you have done is ticked. It stays until every car's papers are in, and two-step sign-in and where we pay you are done. No page calls you a host, offers **Become a host**, or has **Your experiences** or **Treasure trails**.

### F6. Switched off · 3 min · sysadmin
**Steps:** Set **People with cars may apply to hire them out** to No, with a reason. As somebody new, open **Your application**. As somebody half-way through, open theirs.

**Expected:** The first isn't offered **Cars for hire**. The second says "We aren't taking on car owners just now" and keeps what was filled in.

### F7. Declined, then removed · 5 min · sysadmin
**Steps:** Decline an application with a car and a paper. Then remove their details, typing their web address.

**Expected:** They read your note and can't change their cars. After removing, the business, its cars, papers and account are gone.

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

## I. Which car is coming

Set up as the host: the same ride, `Airport to Senchi`, sold twice from the owner's list, with `Airport to Senchi` under **Ride guests choose it for**, **As many as … has on its list of cars** ticked and a start time of 12:00: once as a **Minibus** with Max guests 14, and once as a **Car** with Max guests 4 at a lower rate. The owner has two 14-seat minibuses and a 4-seat car that can go, and one more minibus that is off the road. As a guest, book the minibus for 3 people, three days ahead, and pay.

### I1. What can go · 4 min · backoffice
**Steps:** As the owner, on a phone, open **Drivers** and tap **Choose the car**.

**Expected:** The ride says "No car yet" and "Minibus booked. 3 people". The page says when the car is out from and until about when. The two minibuses are under **What they booked**, the car under **Smaller, if the guest says yes**, and the one off the road under **Not for this ride**, with why. There is nothing about the guest.

### I2. Send it · 3 min · backoffice
**Steps:** Tap a minibus. Under **Who is driving?** give `Kwame Test` and `024 000 0093`. Tap **Send this car**.

**Expected:** Back on **Drivers**, its plate is on the ride with "Kwame Test driving" and "The guest sees the car and the driver's first name". The guest is sent nothing yet.

### I3. What the guest sees · 3 min · guest
**Steps:** Open the booking from its link.

**Expected:** **Your ride on** and its day, a drawing in the car's colour, its make and model and seats, and "Kwame is driving". No plate, no number and no surname, and it says from when they show: 10:00 that day, two hours before.

### I4. One car, one ride · 5 min · backoffice
**Steps:** As a guest book the same ride for the same day again. As the owner choose its car.

**Expected:** The minibus from I2 is under **Not for this ride**, "out until" its time, and **Kwame Test** can't be tapped. The other minibus can go with somebody else driving.

### I5. Another day · 4 min · sysadmin
**Steps:** As the host move the first booking to the next day. As the owner open **Drivers**.

**Expected:** It says "No car yet" again, and the guest's page names no car until one is chosen.

### I6. Two hours before · 10 min · sysadmin
**Steps:** On a booked ride whose pick-up is less than two hours away, choose a car and a driver as its owner. Open the guest's booking.

**Expected:** The guest is sent one message with the plate, the driver's name and the number. The page shows the plate and **Call** with the driver's first name, and "If the plate doesn't match, don't get in." Two hours after the pick-up both are gone.

### I7. The evening before · 10 min · sysadmin
**Steps:** In System → Rules → Playbooks switch on **Tomorrow's ride has no car chosen: remind its owner** and **Still no car: tell the ride's host**. Leave a ride for tomorrow with no car, and look after 18:00 and after 20:00.

**Expected:** From 18:00 its owner is asked who is driving, or there is a task to do it. From 20:00 its host is emailed, and the host's **Drivers** lists it under **Your partners' rides with no car yet**. Choosing a car stops both.

## J. A smaller car

Use a minibus ride as in section I, at least two days ahead, with no car chosen.

### J1. Ask · 3 min · backoffice
**Steps:** As the owner tap **Choose the car**, then the 4-seat car. Read **We ask the guest first**, choose who is driving and tap **Ask the guest**.

**Expected:** It says what you'd be paid for this car and not for the minibus, and what the guest gets back: the minibus's price less the car's, as guests see them. Then "Asked the guest at" the time, and the ride still has no car.

### J2. The guest says no · 3 min · guest
**Steps:** Open the booking from the message. Tap **No, keep the minibus**.

**Expected:** The page asked "Is a smaller car all right", with the car, the seats, the bags it takes and what comes back. After the answer the question is gone. The owner is emailed, and **Drivers** says "The guest said no to the smaller car, so send one like they booked".

### J3. The guest says yes · 6 min · sysadmin
**Steps:** Ask again as in J1 and say yes as the guest. As somebody else in 82Brands open **System → Approvals**.

**Expected:** The guest's page shows the smaller car. One refund for the amount shown waits in Approvals. Nothing has been sent back until it is approved, and whoever sent the car can't approve it.

### J4. Not a seat for everyone · 3 min · backoffice
**Steps:** Book the minibus for 6 people and choose its car as the owner.

**Expected:** The 4-seat car is under **Not for this ride**: "4 seats, and they need 6".

### J5. No answer · 5 min · backoffice
**Steps:** Ask about a smaller car for a ride tomorrow, before 18:00. Answer nothing, and look after 18:00.

**Expected:** The guest's page no longer asks and can't be answered. **Drivers** says "The guest didn't answer about the smaller car, so send one like they booked".
