# Senchi test plan: motion and media

Every guest page now moves in its occasion's own way, an occasion's postcard grows into its page, occasion pages show a hero photo, and **Data and motion** at the foot of every guest page holds three switches for the phone (#113, D95). Report failures by test number.

*Moved word for word from its Claude Doc (first written 6 Dec 2026) on 16 Dec 2026 (#484, D156).*

## 0. Test data and phones

### 0. Set up: three browsers; site data cleared; where the phone's Less motion and Data Saver are · 5 min · guest
**Steps:**

1. **The test site** after the #113 pull request is merged into develop. The seed gives eight occasions a stock hero photo until 8 Feb 2027.
2. **Three browsers:** an Android phone with Chrome, an iPhone with Safari (iOS 18 or later), and a laptop with Chrome. Section B also uses Firefox on the laptop.
3. **Signed in as a sys-admin** in one browser for section E: booking is open only to staff until February.
4. **Start clean:** on each browser, clear the test site's data once (Chrome: the padlock, then Site settings, then Delete data). That resets Data and motion to the phone's own settings.
5. **Know where the phone settings are:**
   - Android, Less motion: Settings, Accessibility, Remove animations.
   - Android, Data Saver: Settings, Network and internet, Data Saver.
   - iPhone, Less motion: Settings, Accessibility, Motion, Reduce Motion.
6. Keep both phone settings **off** unless a test says otherwise, and turn them off again afterwards.
7. **Buzz** only happens on Android. iPhones don't let websites vibrate, so on an iPhone every buzz below is "no buzz".

## A. Each occasion moves its own way

Four moods: **Lively** (birthday or anniversary, graduation, homecoming), **Easy** (lake day-out, romantic weekend, stay by the Volta, wellness, honeymoon, and the home page), **Crisp** (team day-out, business trip) and **Still** (funeral weekend). Use the Android phone or the laptop.

### A1. Anniversary or birthday: lively hero · 1 min · guest
**Steps:** Open `/anniversary-or-birthday`.

**Expected:** The hero card rises into place from a slight tilt with a small bounce, in under half a second, and stays slightly tilted.

### A2. Lake day-out: easy hero · 1 min · guest
**Steps:** Open `/lake-day-out`.

**Expected:** The hero glides up and slows to a stop over about 0.6 s. No bounce.

### A3. Team day-out: crisp hero · 1 min · guest
**Steps:** Open `/team-day-out`.

**Expected:** The hero comes in quickly (about a quarter of a second), rising a little, with no tilt.

### A4. Funeral weekend: still drawn hero · 1 min · guest
**Steps:** Open `/funeral-weekend`.

**Expected:** The hero doesn't move or tilt. It is the dark red drawn card, with no photo.

### A5. Business trip: crisp drawn hero · 1 min · guest
**Steps:** Open `/business-trip`.

**Expected:** It moves like A3 (Crisp), and shows the drawn card, with no photo.

### A6. Chat tiles arrive one by one and shrink when pressed · 2 min · guest
**Steps:** From `/lake-day-out`, tap **Plan your day**.

**Expected:** Each answer tile arrives one after another, about 0.12 s apart. Holding a tile down shrinks it slightly.

### A7. Birthday chat tiles: faster with a bounce · 2 min · guest
**Steps:** Open `/plan/anniversary-or-birthday?chat=1`.

**Expected:** The tiles arrive faster (about 0.09 s apart) with a small bounce, and shrink a little more when pressed than in A6.

### A8. Team chat tiles: almost together · 2 min · guest
**Steps:** Open `/plan/team-day-out?chat=1`.

**Expected:** The tiles arrive almost together (about 0.05 s apart).

### A9. A tile buzzes on Android; not on the funeral weekend · 3 min · guest
**Steps:** On Android, tap a tile in A6.

**Expected:** The phone gives one short buzz. Do the same in `/plan/funeral-weekend?chat=1`: no buzz.

### A10. Keep or skip buzzes on Android; not on iPhone · 3 min · guest
**Steps:** On Android, open `/plan/lake-day-out/ideas` and keep one idea and skip one.

**Expected:** Each decision gives one short buzz. On the iPhone: no buzz.

## B. The postcard becomes the page

Chrome and Safari (iOS 18 or later) grow the card. Firefox doesn't, and just changes page.

### B1. Lake day-out postcard grows into its page · 2 min · guest
**Steps:** On the home page, tap the **Escaping** tab under "Or pick an occasion", then tap the **Lake day-out** postcard.

**Expected:** The card grows into the hero of the Lake day-out page over about 0.6 s while the rest of the page fades in. The hero doesn't then rise in a second time.

### B2. Back shrinks the hero into the postcard · 1 min · guest
**Steps:** Press the browser's back button.

**Expected:** The hero shrinks back into the Lake day-out postcard on the home page.

### B3. Birthday postcard grows with a bounce · 1 min · guest
**Steps:** Back on the home page, tap the Celebrating tab, then **Anniversary or birthday**.

**Expected:** The card grows into the page faster (under half a second), with a small bounce at the end.

### B4. Team day-out postcard grows quickly · 1 min · guest
**Steps:** In the Work and teams tab (the first), tap **Team day-out**.

**Expected:** The card grows into the page quickly (about a quarter of a second).

### B5. Funeral weekend page fades in without growing · 1 min · guest
**Steps:** In the Events tab, tap **Funeral weekend**.

**Expected:** The card doesn't grow: the new page fades in. Then the funeral page's hero is still (as in A4).

### B6. Phone's Less motion: the page changes at once · 3 min · guest
**Steps:** Turn on the phone's Less motion (0.5) and repeat B1.

**Expected:** The page changes at once: nothing grows, fades or rises. Turn it off again.

### B7. Laptop: the card grows into the wide hero · 2 min · guest
**Steps:** Repeat B1 on the laptop at full width.

**Expected:** The card grows into the wide hero the same way.

### B8. Firefox: plain page change then the hero rises · 2 min · guest
**Steps:** Repeat B1 in Firefox on the laptop.

**Expected:** The page changes, then the hero rises into place as in A2. Nothing is broken or doubled.

## C. The hero photo

The stock heroes are placeholders until real photos arrive (#50). No occasion has a clip yet, so **See it move** doesn't appear anywhere: the clip is checked in code and comes with the real media.

| Occasion | Hero |
| --- | --- |
| `/lake-day-out` | A person in a wooden boat on a calm lake |
| `/romantic-weekend` | Restaurant tables beside a flowing river |
| `/stay-by-the-volta` | A made bed with white linen |
| `/team-day-out` | A brightly painted wooden boat on the shore |
| `/anniversary-or-birthday` | A chocolate cake with Happy Birthday in icing |
| `/graduation` | Balloons in many colours |
| `/wellness-reset` | A swimming pool lined with palm trees |
| `/honeymoon` | A pool beside a thatched hut |
| `/funeral-weekend`, `/business-trip`, `/diaspora-homecoming` | The drawn card, no photo |

### C1. Each occasion's hero photo or drawn card · 8 min · guest
**Steps:** Open each occasion in the table on the Android phone.

**Expected:** Each shows the hero listed. On a photo, the name and the line under it are white over a dark fade at the bottom, and easy to read.

### C2. The photo zooms slowly without jumping · 2 min · guest
**Steps:** Stay on `/lake-day-out` for 20 seconds.

**Expected:** The photo zooms in very slowly and back out (18 s each way), without jumping. The words don't move.

### C3. Less motion: the photo is still · 2 min · guest
**Steps:** Turn on the phone's Less motion, reload `/lake-day-out`.

**Expected:** The photo is still. Turn it off again.

### C4. Laptop: the photo fills the card · 1 min · guest
**Steps:** On the laptop, open `/lake-day-out` at full width.

**Expected:** The photo fills the card edge to edge, with no gaps at the corners as it zooms.

### C5. Images blocked: the drawn card instead · 3 min · guest
**Steps:** In Chrome on the laptop, block images for the test site (the padlock, then Site settings, then Images.

**Expected:** Block), then reload `/graduation`. The drawn card shows, with no broken-image icon and no alt text over the card. Set Images back to Allow.

### C6. Screen reader reads the photo's description · 4 min · guest
**Steps:** Use the screen reader (TalkBack or VoiceOver) on `/lake-day-out`.

**Expected:** It reads the photo as "A person in a wooden boat gliding along a calm lake fringed with green", then the heading "Lake day-out".

## D. Data and motion

### D1. The Data and motion sheet and its defaults · 2 min · guest
**Steps:** On any guest page, scroll to the footer and tap **Data and motion**.

**Expected:** A sheet opens from the bottom titled "Data and motion" with "Saved on this phone only." and three switches: **Light on data** off, **Less motion** off, **Buzz when I tap** on. On the laptop it opens in the middle of the screen.

### D2. iPhone: Buzz greyed out · 1 min · guest
**Steps:** On the iPhone, open the sheet.

**Expected:** Buzz when I tap is off and greyed out, with "This phone doesn't let websites buzz (iPhones don't)."

### D3. Light on data: drawn hero and no photo downloaded · 3 min · guest
**Steps:** On `/lake-day-out`, turn **Light on data** on and close the sheet.

**Expected:** The hero changes at once to the drawn blue card. Reload: still the drawn card, and the photo is not downloaded (on the laptop, the Network tab shows no request to images.unsplash.com).

### D4. Light on data: gallery hidden with Show photos · 3 min · guest
**Steps:** With Light on data still on, open a published experience's page from Near you on the home page.

**Expected:** In place of the photos, the lake drawing shows with "Photos are off to save data. Show 2 photos" (or however many it has). Tap it: the photos appear and open full screen when tapped. Reload: they're off again.

### D5. Light on data: cards and tickets drawn; off brings photos back · 3 min · guest
**Steps:** With Light on data still on, look at the Near you cards and the tickets on `/lake-day-out`.

**Expected:** Each shows the drawing, not a photo. Turn Light on data off: the photos come back on the page you're on.

### D6. Less motion in the sheet stops all movement · 4 min · guest
**Steps:** Turn **Less motion** on in the sheet.

**Expected:** Repeat B1, A2 and A6: the page changes at once, the hero doesn't rise, the tiles appear together, and the hero photo doesn't zoom. Turn it off again.

### D7. Phone's Less motion: switch on and greyed · 2 min · guest
**Steps:** Turn on the phone's own Less motion and open the sheet.

**Expected:** Less motion shows on and greyed out, with "Your phone asks for less motion, so nothing here moves." Turn the phone's setting off again.

### D8. Android Data Saver turns Light on data on by itself · 5 min · guest
**Steps:** On Android, clear the site's data (0.4), turn on the phone's Data Saver, then open `/lake-day-out`.

**Expected:** The drawn card shows, and the sheet says Light on data is on, with "Your phone's Data Saver is on, so this started on." Turn it off in the sheet: the photo comes back, even with Data Saver still on. Turn Data Saver off.

### D9. Buzz off stops the buzz · 2 min · guest
**Steps:** On Android, turn **Buzz when I tap** off.

**Expected:** Tapping tiles (A9) and keeping ideas (A10) no longer buzz.

### D10. Choices kept after closing the browser · 2 min · guest
**Steps:** Close the browser completely and open the test site again.

**Expected:** The choices from D3 to D9 are as you left them. On another phone they're the defaults.

### D11. Keyboard: open; switch; Escape returns focus · 3 min · guest
**Steps:** On the laptop, with the keyboard only.

**Expected:** Tab to Data and motion, press Enter, Tab through the three switches, press Space to change one, then Escape. The sheet closes and the focus is back on Data and motion.

## E. The booking confirmed

The trip hub plays the occasion's moment once on each phone, the first time it shows the booking confirmed. Book as a sys-admin (0.3) and pay with Paystack's test card or test mobile money (the guest booking plan, section 0).

### E1. Lake day-out booked: the ripple once · 10 min · sysadmin
**Steps:** Book and pay a Lake day-out.

**Expected:** When the hub says "You're booked", two white rings ripple out from the middle of the pass once, then go. It takes about 1.5 s and nothing else on the page moves.

### E2. Birthday booked after partner yes: confetti once · 12 min · sysadmin
**Steps:** Book and pay an Anniversary or birthday.

**Expected:** Its cake is on request, so the hub says "Paid. The partner is confirming". Keep the hub open on the phone, and on the laptop press \*\*Partner said yes\*\* for each requested stop in System → Payments. Within a minute the hub says "You're booked" and pieces of confetti (yellow, orange, teal, pink and white) burst out of the middle of the pass once and fade within a second.

### E3. Reopening the hub plays nothing · 1 min · sysadmin
**Steps:** Reload either hub, or open it again from its link.

**Expected:** Nothing plays this time.

### E4. Another phone plays it once too · 2 min · sysadmin
**Steps:** Open the E1 link on another phone, or in a private window.

**Expected:** The ripple plays once there too.

### E5. Funeral weekend booked: nothing moves · 12 min · sysadmin
**Steps:** Book and pay a Funeral weekend, then press Partner said yes for its stops as in E2.

**Expected:** When the pass says "You're booked", nothing moves or buzzes.

### E6. Less motion: nothing plays · 10 min · sysadmin
**Steps:** Turn on Less motion (sheet or phone), then book and pay another Lake day-out.

**Expected:** The pass says "You're booked" and nothing plays. Turn it off again.

### E7. Not confirmed yet: nothing plays · 2 min · sysadmin
**Steps:** Look at a booking still waiting for payment, or one waiting for a partner.

**Expected:** Nothing plays until it is confirmed.

### E8. Android may buzz twice when booked · 1 min · sysadmin
**Steps:** On Android, watch the phone when E1 turns to "You're booked".

**Expected:** It may buzz twice. Phones only allow a buzz soon after a tap on the page, so no buzz here is not a failure.

## F. Whole journeys

### F1. Android: home to booked with every motion · 15 min · sysadmin
**Steps:** Android, signed in as a sys-admin, everything at its defaults.

**Expected:** On the home page tap Escaping, then the Lake day-out postcard (it grows into the page, with the boat photo zooming slowly). Tap Plan your day, answer each question with a tile (each tile buzzes), tap Book, pay, and come back to the hub: the ripple plays once. Go back to the home page. Nothing doubles, jumps or flickers along the way.

### F2. iPhone: the same with no buzz · 15 min · sysadmin
**Steps:** The same on the iPhone.

**Expected:** Everything moves the same way, there is no buzz, and the sheet's Buzz switch is greyed out.

### F3. Android with Light on data · 15 min · sysadmin
**Steps:** Android, turn on Light on data from the home page's footer first, then do F1.

**Expected:** Every photo is a drawing (the hero, Near you, the planner's stops), and the booking works the same. Halfway through, turn Light on data off in the sheet: the page you're on gets its photos back.

### F4. Laptop with Less motion; mouse then keyboard · 15 min · sysadmin
**Steps:** Laptop, Less motion on in the sheet, do F1 with the mouse and then with the keyboard only.

**Expected:** Nothing moves, every step still works, and the sheet opens and closes from the keyboard (D11).

## G. A signature moment for each occasion

### G1. The lake answers a tap · 2 min · guest
**Steps:** Open the Lake day-out page and tap the blue postcard at the top, in two or three places. Then tap **See it move** if it shows.

**Expected:** Two rings open where you tapped and fade within about a second. Nothing else on the page moves or opens. See it move plays the clip and opens no ring.

### G2. No other hero does · 2 min · guest
**Steps:** Tap the postcard on the Graduation page, then on the Funeral weekend page.

**Expected:** Nothing happens on either.

### G3. Graduation: caps in the air · 10 min · sysadmin
**Steps:** Book and pay a Graduation, and press Partner said yes for its stops as in E2, with its trip page open.

**Expected:** When the pass says "You're booked", three caps fly up and fall with the confetti, for about 2 seconds. Reload: they don't play again.

### G4. Each occasion's own · 30 min · sysadmin
**Steps:** Do the same for the other occasions, one booking each (or press **Partner said yes** on bookings you already have; each phone plays a booking's moment once).

**Expected:** Anniversary or birthday: three balloons rise. Diaspora homecoming: a plane comes in. Romantic weekend: two hearts meet. Honeymoon: two rings link. A stay by the Volta: a moon and three stars. Wellness reset: a leaf grows and fades, once. Team day-out: two people come to the check mark. Business trip: a case tag swings beside the check mark. Lake day-out: the ripple alone.

### G5. Funeral weekend: none · 10 min · sysadmin
**Steps:** Do the same with a Funeral weekend.

**Expected:** Nothing moves.

### G6. Less motion: none · 5 min · sysadmin
**Steps:** Turn on **Less motion** (Data and motion, at the foot of the page). Tap the Lake day-out postcard, then open a booking that has just been confirmed.

**Expected:** No rings, and nothing plays on the pass. The whole trip page shows as usual (it was blank before #727).
