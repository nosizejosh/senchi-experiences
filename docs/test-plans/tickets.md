# Senchi test plan: tickets and passes

Tests for the ticket's cutout (#1072): every ticket and pass has notches that are real bites out of its edge. On the test site, on a phone; A5 needs an iPhone.

## 0. Test data

### 0. A booking and a shared plan · 10 min · guest
**Steps:**
1. Make a paid Lake day-out booking as the guest booking plan's test data does ([guest booking](guest-booking.md), section 0). Keep the booking page's link.
2. Open the Lake day-out planner again, tap **Plan it together** and follow it to the shared plan (the groups plan's section 0 has the code for joining). Keep its link.

**Expected:** You have a booking page and a shared plan to open in A3 and A4.

## A. The cutout

### A1. Occasion page · 3 min · guest
**Steps:** Open **Lake day-out** and scroll to **Your day**. Look at the top and bottom of each ticket where the dashed line ends. Zoom in with two fingers.

**Expected:** Each ticket has a half-round bite at the top and at the bottom of the dashed line. The ticket's outline curves round each bite. No line runs across a bite, and the page's white shows through it.

### A2. The planner's pass · 3 min · guest
**Steps:** From Lake day-out tap through to the planner. Look at the coloured pass at the top, where the dashed line meets its top and bottom edges. Change the date and the number of people.

**Expected:** The pass has a round bite at each end of the dashed line, in the page's own colour. The date and the people still change, and the bites stay in place.

### A3. The booking page's pass · 3 min · guest
**Steps:** Open the booking page from test 0.

**Expected:** Its pass has the same two bites at the ends of its dashed line. When, Who and the amount read as before.

### A4. A group's pass · 3 min · guest
**Steps:** Open the shared plan from test 0.

**Expected:** Its pass has the same two bites at the ends of its dashed line. When and Who read as before.

### A5. On an iPhone · 5 min · guest
**Steps:** Repeat A1 to A4 in Safari on an iPhone.

**Expected:** The same as on Android: bites at both ends of every dashed line, and no line across any of them.
