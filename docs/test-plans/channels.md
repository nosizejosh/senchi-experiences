# Senchi test plan: channels

A stay's calendars on Airbnb, Booking.com and other channels, both ways, and nights sold twice (#65, D323). Run on staging (develop) with Senchi's test listings. `scripts/channel-check.mjs` checks the same against a stand-in Airbnb; these tests use a Google Calendar as the channel, because a real Airbnb listing needs a real home.

## 0. Test data

| What | Value |
| --- | --- |
| Stays | F2, a flat for two; F5, the garden suite; F5a, the garden studio (Senchi's test listings) |
| The channel | A new Google Calendar called **Test channel** in your own Google account |
| Its link | Google Calendar on a computer → Settings → **Test channel** → Integrate calendar → **Secret address in iCal format** |
| Dates | **C1**, **C2** and **C3**: three free nights at least two weeks away, not next to each other |

### 0. Make the channel's calendar · 5 min · backoffice
**Steps:** Make the **Test channel** calendar. Add an all-day event called **Reserved** on C1. Copy its secret iCal address.

## A. Connecting a channel

### A1. Connect it · 4 min · backoffice
**Steps:** Catalogue → F2, a flat for two → **Airbnb, Booking.com and other channels** → **Connect a channel** → Another channel. Name it **Test channel**, paste the address, **Connect**.

**Expected:** The channel is listed with **calendar.google.com**, "Read" with the time and "1 night taken there", and **Our calendar, for Test channel** with a link to copy. The badge says **Not reading ours yet**. The Google address isn't shown anywhere.

### A2. A link that isn't Airbnb's · 2 min · backoffice
**Steps:** **Connect a channel** → Airbnb, and paste the Google address.

**Expected:** "That isn't an Airbnb link", with where to find the right one on Airbnb. Nothing is added.

### A3. The same link on another stay · 2 min · backoffice
**Steps:** On F5a, the garden studio, connect Another channel with the same Google address.

**Expected:** "That calendar link is already used, on this stay or another. Each stay needs its own listing's link."

### A4. A member can look, not change · 3 min · backoffice
**Steps:** Open F2's page as a Member of the host.

**Expected:** The channel, its site and when it was read. No link of ours, and no buttons.

## B. Sold there, full here

### B1. The night is taken · 3 min · guest
**Steps:** Search C1 on the Stays door for 2 people, 1 night. Then plan a trip for C1 and look for F2, a flat for two.

**Expected:** F2 is full on C1. The day after is open.

### B2. A night sold there a moment ago · 6 min · sysadmin
**Steps:** Add a **Reserved** all-day event on C2 in Test channel. Wait six minutes, don't press Read now, and book F2 for C2.

**Expected:** Not booked: part of the day can't be booked on that date. F2's page shows the calendar was read just then, with 2 nights taken there.

### B3. Cancelled there, open here · 4 min · backoffice
**Steps:** Delete the C2 event. On F2's page, **Read now**. Search C2.

**Expected:** "1 night taken there"; F2 is open on C2. (Google can take a few minutes to change its link's calendar: read again.)

### B4. A studio sold there takes the suite · 5 min · backoffice
**Steps:** Make a second Google Calendar with a **Reserved** event on C3 and connect it to F5a, the garden studio. Search C3 for 2 people.

**Expected:** F5a and F5 are full on C3. F5b is open.

## C. Sold here, closed there

### C1. Our calendar · 5 min · backoffice
**Steps:** Copy **Our calendar, for Test channel** and open it in the browser.

**Expected:** A calendar file whose events all say **Not available** and nothing else: no guest, code or price. Tonight is in it. C1 isn't: it's the channel's own night. On F2's page the badge still says **Not reading ours yet**: you looked, the channel didn't.

### C2. A booking here appears in it · 6 min · sysadmin
**Steps:** Book F2 for C2 and open the link again before paying. Pay with the test card, then open it once more.

**Expected:** Not there while unpaid. Once paid, C2 is in it.

### C3. A closed date appears in it · 3 min · backoffice
**Steps:** Close another free date on F2's **Schedule** and open the link.

**Expected:** The date is in it.

### C4. A new link of ours · 3 min · backoffice
**Steps:** **New link of ours** → **Make a new link**. Open the old one, then the new one.

**Expected:** The question says the old one stops at once. The old link says it isn't found; the new one opens.

### C5. The channel reads ours · 5 min · backoffice
**Steps:** Copy our newest link for Test channel. In Google Calendar on a computer: **Other calendars** → **+** → **From URL**, paste it, **Add calendar**. Reload F2's page.

**Expected:** The badge says **Both ways**, with when it last read ours. Google shows the taken nights as **Not available** (it can take a while to draw them).

## D. When something is wrong

### D1. A calendar that can't be read · 4 min · backoffice
**Steps:** On F2, **Change its link** to `https://example.com/calendar.ics`.

**Expected:** The badge says **Can't be read**, with why. C1 is still full here: its nights stand until it can be read again. Put the Google address back: it reads again.

### D2. A night sold twice · 10 min · sysadmin
**Steps:** With C2 booked and paid on F2 (C2 above), add a **Reserved** event on that date in Test channel. **Read now**, then wait five minutes and reload F2's page.

**Expected:** "A night is sold twice", the date, the booking's code "in F2, a flat for two" and "Test channel in F2, a flat for two". The host's people get one email saying the same, with no guest's name.

### D3. Dealt with · 2 min · backoffice
**Steps:** **Dealt with**. Wait five minutes and reload.

**Expected:** It's gone and stays gone.

### D4. Disconnect · 3 min · backoffice
**Steps:** **Disconnect** Test channel on F2 and confirm. Search C1.

**Expected:** The question says its nights will open here at once. F2 is open on C1, and our old link says it isn't found.

## E. The rules

### E1. The platform's and a host's own · 5 min · sysadmin
**Steps:** System → Bookings → **Airbnb, Booking.com and other channels**: read the five rules. Then Settings → Booking rules as the host's owner: set **Nights kept off the channels, from tonight** to 3, with a reason. Open our calendar for a channel.

**Expected:** Every 15 minutes, 5 minutes, 1 day, 6 hours and 24 hours to start with. After the change, tonight and the next two nights are in our calendar.

## F. One calendar for every channel

Run after A to C, with Test channel connected to F2 again (C1 **Reserved**) and the second calendar to F5a (C3 **Reserved**).

### F1. Every stay, every channel · 5 min · backoffice
**Steps:** Open **Calendar** from the menu and move to the four weeks with C1 and C3.

**Expected:** A row for each stay, with F5a and F5b under F5. F2 has a bar **Test channel** on C1. F5a has one on C3, and F5 shows **↕** that night: its studio is sold. The date closed on F2's schedule in C3 is grey.

### F2. A booking here · 4 min · backoffice
**Steps:** Find the booking paid for in C2 on F2's row. Rest on it, then press it.

**Expected:** The guest's name; resting on it adds the booking's code and dates. Pressing it opens the booking.

### F3. A night sold twice · 8 min · sysadmin
**Steps:** Add a **Reserved** event to Test channel on the date booked in C2. On F2's page, **Read now**. Open Calendar on that date; wait five minutes and reload.

**Expected:** At once, F2 has two rows and both parties show on that night. After five minutes the night is listed at the top with both, and both bars are outlined in red. **Dealt with** clears the list; the bars stay.

### F4. On a phone · 4 min · backoffice
**Steps:** Open Calendar on a phone. Slide the nights sideways, use the arrows and **Today**.

**Expected:** The stays' names stay in place while the nights slide. The arrows move four weeks, and **Today** starts from tonight, in bold.

### F5. A member · 2 min · backoffice
**Steps:** Open Calendar as a Member of the host.

**Expected:** The same calendar, without **Dealt with**.
