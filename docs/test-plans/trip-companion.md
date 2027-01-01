# Senchi test plan: trip companion

Tests for the trip on the day (#132, D204 to D207): the Now card on the booking page, partners' status taps, check-in, See the whole day, and the family link. Run them on staging, on a phone for guest tests and a laptop for back-office tests. Report failures by number (B3, E2). Expected results were worked out by running the code (`scripts/trip-companion-check.mjs` and the production build, 17 Dec 2026), not by hand. `<driver>` is the transfer partner's name and `<pick-up>` the booked pick-up time, as the booking page shows them.

## 0. Test data

A Lake day-out with a pick-up and the island cruise, booked and paid, then moved to today. Two partner logins: the driver and Dodi World.

### 0. Partner logins · 10 min · sysadmin
**Steps:**
1. Give the transfer partner (the one that runs **Transfer from Accra and back**) and **Dodi World** each an owner login, and Dodi World a second login as a member (partner logins plan, section 0).
2. Make sure the transfer partner has a business WhatsApp number on its partner page.

### 01. A trip for today · 10 min · backoffice
**Steps:**
1. On the guest site, plan a **Lake day-out** with the transfer from Accra and the island cruise, for a date a week ahead, 2 people, with your own phone on the allowlist. Book it and pay the deposit on Paystack's test page. Keep the booking link.
2. As the host's owner: Bookings → the booking → **Move**, choose today, keep today's prices, confirm.
3. Open the booking link on your phone.

## A. Now on the booking page

### A1. Now takes the place of Next up · 3 min · guest
**Steps:**
1. Open the booking link from 01.

**Expected:** under the pass, a card in the occasion's colour reads "RIGHT NOW · LAKE DAY-OUT" and, before the pick-up time, "Your driver will collect you at `<pick-up>`" with "I'll tell you when they start." Under it, a strip of four steps (Booked, On the way, Here, Picked up) with Booked filled, a **Call `<driver>`** button, and "Checked `<time>`." There is no Next up card. **Then** lists the island cruise with its time and "in … min" or "in … h …".

### A2. Not on another day · 2 min · guest
**Steps:**
1. Open the booking link of any booked trip that is more than a day away.

**Expected:** Next up shows as before; there is no Right now card.

### A3. Late, nothing heard · 3 min · guest
**Steps:**
1. Use a trip from 01 whose pick-up time was more than 15 minutes ago, with no **I've arrived** or **Picked up** tapped (move another booking to today, or wait).
2. Open its booking link.

**Expected:** "I haven't heard from your driver", then "No update yet, and it's `<now>`. Call first. If there's no answer, a person here will help." (or "No update since `<time>`" after an On my way), with **Call `<driver>`** and **Ask a person on WhatsApp**.

## B. The driver taps

As the transfer partner's owner on a laptop or phone, the booking page open on another phone.

### B1. Today on the partner's Home · 3 min · backoffice
**Steps:**
1. Sign in as the transfer partner's owner.

**Expected:** "Today, 1 trip" (or more), "Tap as you go. The guest sees each tap with its time." The pick-up shows its day, time and people, "No tap yet. The guest sees the plan's time.", a row of minutes 10, 20, 30, 40, 60, and **On my way**.

### B2. On my way needs the minutes · 2 min · backoffice
**Steps:**
1. Tap **On my way** without choosing minutes.
2. Choose **40**, then tap **On my way, about 40 min**.

**Expected:** 1: a message "How far are you?", nothing changes. 2: the grey line reads "On the way, about 40 min · `<time>`"; the big button becomes **I've arrived**; **Undo on the way** shows.

### B3. The guest sees it · 2 min · guest
**Steps:**
1. On the booking page, wait up to 30 seconds (or switch away and back).

**Expected:** "Your driver is on the way", "About 40 minutes, as `<driver>` told me at `<time>`. That's their estimate, not a map." Two steps of the strip are filled. "From `<driver>`'s tap at `<time>`, not a map."

### B4. Here, then undo · 3 min · backoffice
**Steps:**
1. Tap **I've arrived**.
2. Within 2 minutes, tap **Undo driver is here**.
3. Wait 2 minutes after a new tap and look for Undo.

**Expected:** 1: the guest's card reads "Your driver is outside" and "`<driver>` tapped Here at `<time>`." 2: back to "On the way, about 40 min", and the guest's card goes back to on the way. 3: Undo has gone.

### B5. The guest's number · 3 min · backoffice
**Steps:**
1. Within 2 hours of the pick-up time, tap **Show the guest's number**.
2. On a pick-up more than 2 hours away, look at the same box.

**Expected:** 1: the lead guest's first name only, "lead guest", and **Call `<first name>`**. 2: "The lead guest's name and phone show from 2 hours before the pick-up to 2 hours after." and no button.

### B6. Picked up · 2 min · backoffice
**Steps:**
1. Tap **Picked up**.

**Expected:** the guest's card reads "You're on your way", "Picked up at `<time>`.", all four steps filled. A minute later Now moves to the island cruise.

## C. Check-in at the cruise

On the booking page once the pick-up is Picked up.

### C1. I'm here · 2 min · guest
**Steps:**
1. Tap **I'm here**.

**Expected:** "You're checked in", "Dodi World knows you're here. Island cruise is at `<time>`." and **Undo, I'm not there yet**. Dodi World's Home shows "The guest checked in · `<time>`" and offers **Boarding** first.

### C2. Undo · 1 min · guest
**Steps:**
1. Within 2 minutes, tap **Undo, I'm not there yet**.

**Expected:** **I'm here** is back; Dodi World's line goes back to "No tap yet."

### C3. Tell me when I arrive · 4 min · guest
**Steps:**
1. Turn on **Tell me when I arrive**.
2. Tap **Not now**, then turn it on again and tap **Allow**; let the browser ask for your location and allow it.

**Expected:** 1: a sheet "Let me notice when you arrive?" with three lines: only while this page is open; never sent or kept; you can still tap I'm here. 2: "On while this page is open. You're about … km away." If you are within 300 m of Akosombo port, it checks you in by itself.

### C4. Far away, tapping anyway · 2 min · guest
**Steps:**
1. With Tell me when I arrive on and far from the port, tap **I'm here**.

**Expected:** "You look about … km from Akosombo port", "If that's wrong, check in anyway." with **Check in anyway** and **Not yet**.

### C5. Location refused · 2 min · guest
**Steps:**
1. In a fresh tab, turn on Tell me when I arrive, tap **Allow**, then refuse the browser's location question.

**Expected:** "Location is off, so I can't notice. I'm here works the same." **I'm here** still checks you in.

## D. The whole day

### D1. See the whole day · 2 min · guest
**Steps:**
1. Tap **See the whole day**.

**Expected:** today's stops on a dawn-to-dusk bar, each with its partner, place and status ("On the way, about 40 min", "Arrived", or "Not yet"), the current one outlined, and a line "Now `<time>`" between the stops before and after now. The button reads **Hide the whole day**.

## E. The family link

### E1. Turn it on · 2 min · guest
**Steps:**
1. Turn on **Let family follow along**.

**Expected:** a link `/live/…`, "Stops working `<the day after the trip>`. Opened 0 times.", **Send on WhatsApp**, **Copy link** and **Stop sharing**.

### E2. What family see · 3 min · guest
**Steps:**
1. Open the link on another phone, signed out.

**Expected:** "`<first name>`'s trip", a line such as "`<first name>`'s driver is on the way, about 40 minutes as of `<time>`.", today's stops with times, partners and statuses. No surname, phone number, booking code, price or map. Back on the booking page, after 30 seconds: "Opened once."

### E3. Stop sharing · 2 min · guest
**Steps:**
1. Tap **Stop sharing**.
2. Reload the family link.
3. Turn sharing on again and open the old link and the new one.

**Expected:** 2: "`<first name>` has stopped sharing this trip" and "There's nothing more to see on this link." 3: the old link still says it stopped; the new one shows the trip.

### E4. A surprise can't be shared · 3 min · guest
**Steps:**
1. On the day of a booking made from a surprise plan (groups plan), open its booking page.

**Expected:** no **Let family follow along** card.

### E5. No signal on the family's phone · 3 min · guest
**Steps:**
1. With sharing on, open the new link on the other phone, then close the tab.
2. Switch on flight mode and open the link again.

**Expected:** 2: "No signal right now", not the trip. The family link isn't in the list of pages kept on the phone.

## F. Dodi World on the day

As Dodi World's owner, then member.

### F1. Boat taps · 3 min · backoffice
**Steps:**
1. Tap **Guests arrived** (or **Boarding** if the guest checked in), then **Back**.

**Expected:** each shows on the grey line with its time; the guest's Now card reads "Island cruise: boarding now", then "Back from Island cruise". There's no guest number box on the cruise.

### F2. A member reads only · 2 min · backoffice
**Steps:**
1. Sign in as Dodi World's member.

**Expected:** Today shows the stops and what's been tapped, with "Only your organisation's owners and admins can tap" and no tap buttons.

## G. The driver's own number

Run on the trip from 01, on its day, with a pick-up (#1289).

### G1. Off, as shipped · 3 min · guest
**Steps:**
1. Before changing anything, have the pick-up partner's owner add a driver on **Drivers**: `Kofi Test`, `024 000 0099`, `White Hiace, GR 1234-24`.
2. Open the booking link from 01.

**Expected:** the card has **Call `<partner>`** (the partner's business number). Nothing on it names Kofi Test or the car.

### G2. On, with a driver · 3 min · sysadmin
**Steps:**
1. System → Reminders → **The trip on the day**: set **Guests see their driver's own number** to **On, when known**, give a reason, save.
2. After a minute, open the booking link again.

**Expected:** the card says "Driving you: Kofi Test, +233240000099, in White Hiace, GR 1234-24." and has **Call Kofi Test**, which rings that number.

### G3. On, with no driver · 3 min · sysadmin
**Steps:**
1. Make a second trip as in 01, moved to today, and leave its pick-up without a driver. Open its booking link.

**Expected:** **Call `<partner>`**, as in G1, and no driver line.

### G4. The morning message · 3 min · sysadmin
**Steps:**
1. With WhatsApp on and the switch still on, leave a trip for tomorrow with a driver entered. Read the guest's message the next morning (from 08:00, or 90 minutes before an earlier pick-up).

**Expected:** it says "Pick-up at `<time>`. Your driver is Kofi Test, +233240000099, in White Hiace, GR 1234-24." With the switch off, or no driver entered, it says "Pick-up at `<time>` with `<partner>`, `<partner's number>`."

### G5. Switch it off again · 1 min · sysadmin
**Steps:**
1. System → Reminders → **The trip on the day**: set **Guests see their driver's own number** back to **Off**, give a reason, save. After a minute, open the booking link from 01.

**Expected:** **Call `<partner>`** again, and nothing names the driver.

