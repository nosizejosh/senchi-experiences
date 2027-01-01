# Senchi test plan: the planner

**How to use this plan**

Run these on the live site once PR #163 is merged and deployed. Tick each test that passes; for one that fails, send me its number and what you saw ("C4 fail: lunch stayed at 15:30"), or comment on the test here.

- **Site:** [senchi-experiences-production.up.railway.app](https://senchi-experiences-production.up.railway.app). **Back office:** Catalogue at `/admin/senchi/catalogue`.
- **Device:** your phone (Chrome on Android or Safari on iPhone) unless a test says laptop.
- **The lake day** means `/plan/lake-day-out`. Unless a test says otherwise, start from **Sat 12 Dec, 2 people** with the occasion's own day: tap **Start over** if the boarding pass says "Your version of".
- **Prices:** meals below assume the seeded rates (GH₵350, 450, 500 net, 15% markup). **P** is the cruise's guest price a person, which you note in 0.5.
- **When and who** on the Stays door and a stay's page is one line; tapping it opens a sheet (section AS; Stays test plan C for **Where**). Where a test says to pick a date, set Nights or change Who there, do it in the sheet, then tap **Show stays** or **Use these nights**. Typing it is quickest: `two nights from 25 march for 3 people`.
- Public lists refresh every 10 minutes and occasion pages every 5, so after a back office change wait 10 minutes before testing what guests see.

**Reporting back**

Send failures only, one line each, in any order. A screenshot helps for anything visual.

```
C4 fail · iPhone Safari · lunch went to 15:00 but showed red "Starts before…"
D20 fail · iPhone Safari · no mic shown
F5 note · Android Chrome · "Full" took two taps to show
```

I'll open a bug issue for each, fix it with a check so it can't come back, and add the retest here. When everything passes, say "planner tests done" and I'll close the loop on #111's first two screens.

**Already found and fixed while writing this plan (PR #163):** #160 free time offered stops that would clash · #161 an emptied day still showed an end time · #162 no warning on a late return · #164 stays and day passes laid out as lunch · #165 the romantic weekend's cruise after dinner · #166 venue transport treated as an Accra pick-up · #168 a saved plan stopped pricing after a stop was unpublished · #169 spoken hours in words ignored · #170 the date picker allowed dates the planner can't price. Deferred: #167, a midweek default for business trips.

*Was "Senchi test plan: the planner (PRs #158, #159)".*

*Moved word for word from its Claude Doc (first written 30 Nov 2026) on 16 Dec 2026 (#484, D156).*

## 0. Test data (once, in the back office)

These are test values: ticking the publishing checks here doesn't mean the rates are in writing. Everything is cleared before go-live.

- [x] **0.1** Catalogue → Products → **Riverside lunch**. Check the partner's net rate is GH₵350 and markup 15%. Turn off "This rate is an estimate", turn on "Partner's rate is in writing" and "Partner's terms are on file", tap **Mark tested today**, then **Save and publish**. Expect: guest price **GH₵411**; the Publishing panel lists nothing missing; status Published. If it says "The partnership is not active", that's a fail.
- [x] **0.2** The same for **Celebratory riverside lunch** (net GH₵450). Expect: guest price **GH₵528**, published.
- [x] **0.3** The same for **Riverside dinner** (net GH₵500). Expect: guest price **GH₵587**, published.
- [x] **0.4** Open **Island cruise on the Volta** → Schedule: days **Sat** and **Sun**, start times `10:00, 14:00`, places **20**, **Add rule**. Then Closed dates: **26 Dec 2026**, Closed on, note "Test: closed", **Save date**; and **27 Dec 2026**, Closed off, places **3**, note "Test: 3 places", **Save date**. Expect: the rule reads "Sat, Sun · 10:00, 14:00 · 20 places"; both dates listed.
- [x] **0.5** Note the cruise's guest price on its product page. This is **P** below.
- [x] **0.6** Leave the transfer, lodge, day pass, cake and set-up as drafts. Wait 10 minutes. Expect: on the home page, "Near you" now lists the three Afrikiko meals with their prices.

## A. Getting to the planner

### A1. Home → tap the Lake day-out postcard → on its page tap Plan your day… · 2 min · guest
**Steps:** Home → tap the Lake day-out postcard → on its page tap **Plan your day** (the dashed box under the price).

**Expected:** `/plan/lake-day-out` opens in the occasion's colours with "Back to Lake day-out" at the top.

### A2. Tap Back to Lake day-out · 2 min · guest
**Steps:** Tap **Back to Lake day-out**.

**Expected:** The occasion page again.

### A3. Open each bookable occasion's page · 3 min · guest
**Steps:** Open each bookable occasion's page: Romantic weekend, Team day out, Anniversary or birthday, Graduation, Funeral weekend, Business trip.

**Expected:** Each shows **Plan your day**, and its planner opens in that occasion's look. Funeral weekend stays quiet (no motion or bright extras).

### A4. Open a coming-soon occasion (Honeymoon) page · 2 min · guest
**Steps:** Open a coming-soon occasion (Honeymoon) page.

**Expected:** No Plan your day box, only the sign-up.

### A5. Type /plan/honeymoon in the address bar · 2 min · guest
**Steps:** Type `/plan/honeymoon` in the address bar.

**Expected:** A "Coming soon" pass and "I can't plan this one yet. Join the list and I'll tell you when it opens." The link goes to the Honeymoon sign-up.

### A6. Type /plan/no-such-trip · 2 min · guest
**Steps:** Type `/plan/no-such-trip`.

**Expected:** "Page not found".

### A7. In the lake day planner, tap Tell me when booking opens · 2 min · guest
**Steps:** In the lake day planner, tap **Tell me when booking opens**.

**Expected:** The Lake day-out page, scrolled to "Booking opens in February 2027" and the sign-up form.

### A8. Search engines · 3 min · guest
**Steps:** Search engines: open `/plan/lake-day-out`, then view the page source (laptop) or share the link to a chat that shows previews.

**Expected:** The page title is "Plan your lake day-out · Show Up And Go" and the source has `noindex` (planners stay out of search).

## B. The day against the sky

### B1. Open the lake day planner fresh (a private window, or after clearing… · 3 min · guest
**Steps:** Open the lake day planner fresh (a private window, or after clearing the site's data).

**Expected:** The pass says "Your day out", Lake day-out and its tagline; **When** is the next Saturday at least 3 days away; **Who** is 2.

### B2. Tap When and pick Sat 12 Dec · 2 min · guest
**Steps:** Tap **When** and pick Sat 12 Dec.

**Expected:** The phone's date picker opens; days before today can't be picked; the pass shows "Sat 12 Dec" and the prices refresh.

### B3. Read the day top to bottom (Sat 12 Dec, 2 people) · 4 min · guest
**Steps:** Read the day top to bottom (Sat 12 Dec, 2 people).

**Expected:** In order: **07:00** Return transfer from Accra, "Not open for booking yet", Price to confirm · "About 1 h 40 to Akosombo" · **10:00** Island cruise on the Volta, "Dodi World, 5 hours", 2 × P, "2 people × P", Open that day · **15:30** Riverside lunch, "Afrikiko Riverfront", **GH₵822** (2 people × GH₵411), Partner confirms · Drive back to Accra · **18:40** Home in Accra. No free time box. (With no place set on the cruise and the lunch: "About 1 h 30 on the Akosombo road", home 18:30.)

### B4. Read the bar at the foot · 2 min · guest
**Steps:** Read the bar at the foot.

**Expected:** "GH₵(2P + 822) so far for 2", a bar about two-thirds full, and "2 of 3 stops priced, 1 to confirm with partners". No per-person figure (the transfer isn't priced).

### B5. Tap + once (3 people) · 2 min · guest
**Steps:** Tap **+** once (3 people).

**Expected:** Lunch **GH₵1,233** (3 × GH₵411), cruise 3 × P, the total updates within a second.

### B6. Tap − down to 1, then try again · 2 min · guest
**Steps:** Tap **−** down to 1, then try again; tap **+** up to 10, then try again.

**Expected:** − greys out at 1 and + at 10 (this occasion takes 1 to 10).

### B7. Romantic weekend planner, Sat 12 Dec · 3 min · guest
**Steps:** Romantic weekend planner, Sat 12 Dec.

**Expected:** Who is fixed at 2 (both buttons grey). Day: 07:00 transfer · drive · **10:00** Cruise on the Volta · **15:00** "3.5 hours free" · **18:30** Riverside dinner **GH₵1,174** (2 × GH₵587) · **20:00** Two nights with breakfast, Price to confirm · **20:00** The night. No drive home.

### B8. Team day out planner, Sat 12 Dec · 3 min · guest
**Steps:** Team day out planner, Sat 12 Dec.

**Expected:** Who starts at 10 and goes 10 to 40. Day: 07:00 Group transfer from Accra · drive · **09:00** Resort day pass with lunch · **14:30** Volta cruise for the group, in red: "The last start that day is 14:00; the stops before run past it" · drive back · **21:00** Home in Accra.

### B9. Graduation planner, Sat 12 Dec · 2 min · guest
**Steps:** Graduation planner, Sat 12 Dec.

**Expected:** 07:00 transfer · drive · **10:00** Island cruise · **15:30** Celebratory riverside lunch **GH₵1,056** (2 × GH₵528) · drive back · **18:30** Home in Accra.

### B10. Funeral weekend planner · 3 min · guest
**Steps:** Funeral weekend planner.

**Expected:** **09:00** Transport to and from the venue · **14:00** Rooms for the family, with early breakfast · **14:00** The night. No Accra pick-up or drive. Bar: "GH₵0 so far", "0 of 2 stops priced".

### B11. Business trip planner · 2 min · guest
**Steps:** Business trip planner.

**Expected:** 07:00 Return transfer from Accra · drive · **14:00** Midweek nights with breakfast · The night. (Its day starts on a Tuesday, #167.)

### B12. Anniversary or birthday planner · 2 min · guest
**Steps:** Anniversary or birthday planner.

**Expected:** **09:00** Celebration cake · **09:00** Simple decorated set-up · **09:00** The end of your day. Both Price to confirm.

### B13. Look at the sky band on the left of each day · 2 min · guest
**Steps:** Look at the sky band on the left of each day.

**Expected:** It runs from dawn pink through day blue to dusk orange, behind the dots, and ends at the last row.

## C. Shaping the day

Lake day, Sat 12 Dec, 2 people, starting from the occasion's own day each time (Start over).

**Tap a stop**

### C1. Tap the Riverside lunch card · 3 min · guest
**Steps:** Tap the **Riverside lunch** card.

**Expected:** A sheet rises: "Food, 15:30", Riverside lunch, "I've put this at 15:30, ending about 16:45.", **Earlier** and **Later**, "Or swap for" listing Celebratory riverside lunch (Afrikiko Riverfront, GH₵528 a person) and Riverside dinner (GH₵587 a person), then **Remove from my day**. **Done** or tapping the dimmed page closes it.

### C2. In the lunch sheet tap Later · 3 min · guest
**Steps:** In the lunch sheet tap **Later**.

**Expected:** Lunch moves to **16:00**, red: "Lunch is usually served until 16:00; I'd check with the kitchen"; "An hour free" appears at 15:00; home **19:00**. The strip at the foot says "Moved riverside lunch to 16:00." with **Undo**.

### C3. Tap lunch again · 2 min · guest
**Steps:** Tap lunch again.

**Expected:** A **Move to 15:30** button and "You chose 16:00. I'd suggest 15:30 here." Tap it: lunch back at 15:30, no red, "Back to my suggested time for riverside lunch."

### C4. Lunch → Earlier · 2 min · guest
**Steps:** Lunch → **Earlier**.

**Expected:** Lunch **15:00–16:15**, a "Your time" tag, no red (the cruise ends at 15:00); "45 minutes free" at 16:15; home 18:30.

### C5. Lunch → swap for Celebratory riverside lunch · 2 min · guest
**Steps:** Lunch → swap for **Celebratory riverside lunch**.

**Expected:** "Swapped riverside lunch for celebratory riverside lunch."; that lunch at 15:30, **GH₵1,056**; the pass now says "Your version of" with **Start over**; the bar total rises by GH₵234.

### C6. Start over, then swap lunch for Riverside dinner · 3 min · guest
**Steps:** Start over, then swap lunch for **Riverside dinner**.

**Expected:** Dinner at **18:30**, **GH₵1,174**; "3.5 hours free" from 15:00; drive back 20:00; **Home in Accra 21:30** with red "That gets you home at 21:30. I'd start earlier or drop a stop."

### C7. Tap the Return transfer card · 3 min · guest
**Steps:** Tap the **Return transfer** card.

**Expected:** "Getting there, 07:00", "Your driver collects you in Accra and brings you home. Times move with your day.", no Earlier/Later, no grip dots, and Remove. Tap **Remove**: the day starts at **10:00** with the cruise, lunch 15:30, "The end of your day" **16:45**.

### C8. With the transfer removed (C7), read the bar · 2 min · guest
**Steps:** With the transfer removed (C7), read the bar.

**Expected:** Every stop priced, so a full total: "GH₵(2P + 822) for 2, GH₵(P + 411) each" and "2 of 2 stops priced", bar full.

### C9. Start over, then remove the cruise · 2 min · guest
**Steps:** Start over, then remove the **cruise**.

**Expected:** Lunch at **12:00**, "4 hours free" from 13:15, drive back 17:00, home 18:30.

### C10. Tap the cruise · 2 min · guest
**Steps:** Tap the cruise.

**Expected:** No "Or swap for" (no other experience is published yet), only Earlier, Later and Remove.

**Free time**

### C11. Start over, remove the lunch, then tap "2 hours free" (from 15:00) · 2 min · guest
**Steps:** Start over, remove the lunch, then tap "**2 hours free**" (from 15:00).

**Expected:** A sheet "From 15:00", "2 hours free", offering Riverside lunch and Celebratory riverside lunch, but **not** Riverside dinner (dinner starts at 18:30).

### C12. Tap Add on Celebratory riverside lunch · 2 min · guest
**Steps:** Tap **Add** on Celebratory riverside lunch.

**Expected:** "Added celebratory riverside lunch at 15:00."; it sits at 15:00–16:15 with "Your time"; "45 minutes free" after it.

### C13. Pick a weekday (Wed 16 Dec), Start over, and tap the free time after… · 3 min · guest
**Steps:** Pick a weekday (Wed 16 Dec), Start over, and tap the free time after lunch ("An hour free", 15:45).

**Expected:** "Nothing I can book fits an hour yet. Keep it for doing nothing, or tell me what you'd like and I'll pass it to your host when you book."

**Drag**

### C14. Hold the six dots on the cruise card and drag down slowly · 3 min · guest
**Steps:** Hold the six dots on the cruise card and drag down slowly.

**Expected:** The card lifts and follows your finger, the page doesn't scroll, the hour beside it and "Drop at …" step by half an hour. Let go at 10:30: cruise **10:30**, red "This starts at 10:00 or 14:00 only", lunch 16:00, home 19:00.

### C15. Drag the cruise to 14:00 · 2 min · guest
**Steps:** Drag the cruise to **14:00**.

**Expected:** Cruise 14:00–19:00 with "Your time" and no red; lunch **19:30**; home **22:30** with the red late-home note.

### C16. Start over and drag the lunch up to 09:00 · 2 min · guest
**Steps:** Start over and drag the **lunch** up to **09:00**.

**Expected:** Lunch moves above the cruise: 09:00 lunch, red "Lunch is served from 12:00"; free time; the cruise moves to its **14:00** start; home 20:30.

### C17. Start over and drag lunch to 12:30 · 2 min · guest
**Steps:** Start over and drag lunch to **12:30**.

**Expected:** Lunch stays after the cruise in the list, red "Starts before island cruise on the Volta ends at 15:00".

### C18. Tap the cruise card itself (not the dots), and tap the dots without… · 2 min · guest
**Steps:** Tap the cruise card itself (not the dots), and tap the dots without moving.

**Expected:** Tapping the card opens its sheet; a tap on the dots with no drag changes nothing.

**Undo, start over, empty**

### C19. Make three changes (Later on lunch, swap it, remove the transfer),… · 2 min · guest
**Steps:** Make three changes (Later on lunch, swap it, remove the transfer), then tap **Undo** three times.

**Expected:** Each Undo steps one change back, ending at the occasion's own day; the strip says "Put back as it was."

### C20. Make a change, then tap Start over on the pass · 2 min · guest
**Steps:** Make a change, then tap **Start over** on the pass.

**Expected:** "Back to the lake day-out as I first laid it out."; the pass says "Your day out" again.

### C21. Remove every stop · 2 min · guest
**Steps:** Remove every stop.

**Expected:** No rows; "Your day is empty. Start over with my plan."; the bar says "GH₵0 nothing planned yet".

## D. Talking and the mic

Lake day, Sat 12 Dec, 2 people, the occasion's own day. Type each line in the box at the foot and tap **Change** (or the keyboard's Go). The box empties after each change.

**The date and the group**

### D1. make it 6 people on Sunday · 2 min · guest
**Steps:** `make it 6 people on Sunday`

**Expected:** Who 6, When the coming Sunday; "Done: 6 people, Sunday … December. I've priced the day again." The cruise still starts at 10:00 (it runs Sundays).

### D2. we're twelve · 2 min · guest
**Steps:** `we're twelve`

**Expected:** Who 10 and "Done: 10 people (this day takes 1 to 10). …"

### D3. 13 March · 2 min · guest
**Steps:** `13 March`

**Expected:** When Sat 13 Mar (2027), "Saturday 13 March".

### D4. tomorrow · 2 min · guest
**Steps:** `tomorrow`

**Expected:** Tomorrow's date. On a weekday the cruise shows "Closed that day" and a banner "Some stops are closed or full on … Try another day."

### D5. on the 31st · 2 min · guest
**Steps:** `on the 31st`

**Expected:** Thursday 31 December.

**A stop**

### D6. move lunch to 3pm · 2 min · guest
**Steps:** `move lunch to 3pm`

**Expected:** "Moved riverside lunch to 15:00."; lunch 15:00–16:15 with "Your time", no red.

### D7. lunch at 2 · 2 min · guest
**Steps:** `lunch at 2`

**Expected:** Lunch 14:00, red "Starts before island cruise on the Volta ends at 15:00" (2 without am/pm reads as afternoon).

### D8. cruise at 2pm · 2 min · guest
**Steps:** `cruise at 2pm`

**Expected:** Cruise 14:00, lunch 19:30, home 22:30 with the late-home note.

### D9. skip the cruise · 2 min · guest
**Steps:** `skip the cruise`

**Expected:** "Took island cruise on the Volta out of your day."; **Undo** brings it back.

### D10. no lunch please · 2 min · guest
**Steps:** `no lunch please`

**Expected:** Lunch removed.

### D11. 6 of us and move lunch to 4pm · 2 min · guest
**Steps:** `6 of us and move lunch to 4pm`

**Expected:** Both happen: "Moved riverside lunch to 16:00. Done: 6 people. I've priced the day again." Lunch shows the red kitchen note.

### D12. remove the transfer · 2 min · guest
**Steps:** `remove the transfer`

**Expected:** Transfer gone, the day starts at 10:00, the bar shows a full total and a price each.

**Things I shouldn't understand (yet)**

### D13. hello · 2 min · guest
**Steps:** `hello`

**Expected:** "I can change the date, the group, or a stop. Try "6 of us on Sunday", "move lunch to 3pm" or "skip the cruise"." Nothing changes.

### D14. add a cake · 2 min · guest
**Steps:** `add a cake`

**Expected:** The same help line; nothing added (adding by voice comes later).

### D15. lunch at 3:20 · 2 min · guest
**Steps:** `lunch at 3:20`

**Expected:** The help line; lunch doesn't move (times go in quarter hours).

### D16. lunch sounds great · 2 min · guest
**Steps:** `lunch sounds great`

**Expected:** The help line; nothing changes.

**The mic** (shown only in browsers that can turn speech into text)

### D17. Android Chrome · 2 min · guest
**Steps:** Android Chrome: tap the round orange mic.

**Expected:** The phone asks for the microphone once; the orb pulses; the box shows "Listening…" then your words. Say "make it four people": Who becomes 4 with the Done line.

### D18. Tap the mic, then tap it again before speaking · 2 min · guest
**Steps:** Tap the mic, then tap it again before speaking.

**Expected:** It stops listening and the pulse ends; nothing changes.

### D19. Deny the microphone when asked (or turn it off in site settings),… · 2 min · guest
**Steps:** Deny the microphone when asked (or turn it off in site settings), then tap the mic.

**Expected:** The pulse stops; typing still works; no error screen.

### D20. iPhone Safari · 2 min · guest
**Steps:** iPhone Safari.

**Expected:** The mic shows and works as D17. If there's no mic at all, tell me (some browsers can't do speech; then the box alone is right).

### D21. Say "move lunch to three pm" · 2 min · guest
**Steps:** Say "move lunch to three pm".

**Expected:** Lunch 15:00, whether the box shows "3 p.m." or "three pm". If nothing changes, report exactly what the box showed.

### D22. Children in your own words · 4 min · guest
**Steps:** On a fresh `/plan/lake-day-out`, type each of these in the talk box and send it, one after the other:
1. "2 adults and 2 children"
2. "make it 6 people"
3. "three kids and a cot"
4. "no kids, and we don't need a cot"
5. "a kids party for 8"

**Expected:** Who and the Done line, and **Your wishes for your host** below the day:
1. 4, "Done: 2 adults, 2 children." and "Travelling with 2 children"
2. 6, "Done: 4 adults, 2 children."; the wish stays
3. 7, "Done: 4 adults, 3 children and a cot." and "Travelling with 3 children", "A cot, please"
4. 4, "Done: 4 people." and no wishes
5. 8, "Done: somewhere lively, 8 people." and no wishes

Then "three of us and a child" is 4 ("3 adults, 1 child"), "another child" 5, and "we need a child seat" changes nobody.

## E. Saving, coming back and losing signal

Plans are kept on the phone only, never on our server.

### E1. On the lake day set Sun 13 Dec and 5 people, then reload the page · 2 min · guest
**Steps:** On the lake day set Sun 13 Dec and 5 people, then reload the page.

**Expected:** Still Sun 13 Dec and 5; "Saved on this phone" at the top right.

### E2. Shape the day (type "cruise at 2pm", then swap lunch for Celebratory… · 3 min · guest
**Steps:** Shape the day (type "cruise at 2pm", then swap lunch for Celebratory riverside lunch), close the tab, then open the planner again from the home page.

**Expected:** The shaped day exactly as you left it, the cruise still at 14:00 tagged "Your time", and the pass saying "Your version of".

### E3. After E2's reopen, look for Undo · 2 min · guest
**Steps:** After E2's reopen, look for Undo.

**Expected:** No Undo strip (undo history lasts only while the page is open).

### E4. With the lake day shaped, open the Graduation planner, change it,… · 2 min · guest
**Steps:** With the lake day shaped, open the Graduation planner, change it, then go back to the lake day.

**Expected:** Each occasion keeps its own plan.

### E5. Tap Start over, then reload · 2 min · guest
**Steps:** Tap **Start over**, then reload.

**Expected:** The occasion's own day.

### E6. Open the planner in a private (incognito) tab, change it, close the… · 2 min · guest
**Steps:** Open the planner in a private (incognito) tab, change it, close the tab, open a new private tab.

**Expected:** A fresh plan; nothing kept.

### E7. Open the same planner link on a second phone · 2 min · guest
**Steps:** Open the same planner link on a second phone.

**Expected:** The default plan there, not yours (sharing a plan comes with group trips, epic #98).

### E8. Load the planner, switch on airplane mode, tap + · 3 min · guest
**Steps:** Load the planner, switch on airplane mode, tap **+**.

**Expected:** After a moment, "I could not price the day just now. Check your connection and try again." The day still shows. Turn airplane mode off and tap **−**: the message goes and prices return.

### E9. Swap lunch for Celebratory riverside lunch · 3 min · backoffice
**Steps:** Swap lunch for Celebratory riverside lunch. In the back office, **Unpublish** Celebratory riverside lunch. Back on the planner, reload.

**Expected:** "Celebratory riverside lunch is no longer offered, so I took it out." and the rest priced. Then publish it again (Save and publish) for the later tests.

### E10. Right after E9's unpublish (within 10 minutes), open the lunch's swap… · 3 min · guest
**Steps:** Right after E9's unpublish (within 10 minutes), open the lunch's swap list.

**Expected:** It may still offer Celebratory riverside lunch (the list refreshes every 10 minutes); if you add it, it's taken out again with the same note, never a broken bar.

## F. Availability and schedules

These rely on the cruise schedule from 0.4 (weekends at 10:00 and 14:00, 20 places; 26 Dec closed; 27 Dec 3 places). Lake day, the occasion's own day.

### F1. Sat 12 Dec, 2 people · 2 min · guest
**Steps:** Sat 12 Dec, 2 people.

**Expected:** Cruise at **10:00**, green "Open that day"; no banner.

### F2. Sun 13 Dec · 2 min · guest
**Steps:** Sun 13 Dec.

**Expected:** The same.

### F3. Wed 16 Dec · 2 min · guest
**Steps:** Wed 16 Dec.

**Expected:** Cruise red "Closed that day" and laid out at 09:00; banner "Some stops are closed or full on Wednesday 16 December. Try another day." The bar still shows prices.

### F4. Sat 26 Dec · 2 min · guest
**Steps:** Sat 26 Dec.

**Expected:** Cruise "Closed that day" and the banner (the test closed date).

### F5. Sun 27 Dec with 2, then 3, then 4 people · 2 min · guest
**Steps:** Sun 27 Dec with 2, then 3, then 4 people.

**Expected:** Open at 2 and 3; at 4, red "Full that day" and the banner.

### F6. Team day out, Sat 12 Dec · 2 min · guest
**Steps:** Team day out, Sat 12 Dec: 20 people, then 21.

**Expected:** Open at 20; Full at 21 (the cruise has 20 places).

### F7. Any date · 2 min · guest
**Steps:** Any date.

**Expected:** Lunch, dinner and the transfer never say Open or Closed (they have no schedule): priced meals show "Partner confirms", drafts show only "Price to confirm".

### F8. Open the When picker and scroll forward · 2 min · guest
**Steps:** Open the When picker and scroll forward.

**Expected:** It stops about 18 months from today (the last date the planner can price). Needs PR #163.

### F9. In the back office add a closed date for Sat 12 Dec on the cruise,… · 2 min · backoffice
**Steps:** In the back office add a closed date for Sat 12 Dec on the cruise, then reload the planner on Sat 12 Dec.

**Expected:** "Closed that day" straight away (schedules aren't cached). Remove the date afterwards.

### F10. In the back office change Riverside lunch's net rate to GH₵400 (guest… · 2 min · backoffice
**Steps:** In the back office change Riverside lunch's net rate to GH₵400 (guest price **GH₵470**), say why the price changes (two-step sign-in on), save, wait 5 minutes, reload the lake day for 2 people.

**Expected:** Lunch **GH₵940**. Set it back to GH₵350 (GH₵411).

## G. Whole journeys

Each is one guest's path from start to finish, to catch breaks between screens. Use a private tab so each starts fresh.

### G1. A celebrating guest · 4 min · guest
**Steps:** Home → tap **Celebrating** → tap the **Graduation** postcard → **Plan your day** → say or type "6 of us on Sunday" → tap lunch, swap it for **Riverside lunch** → drag the cruise to 14:00 → read the late-home note → **Undo** → **Tell me when booking opens** → leave a WhatsApp number, tick consent, send.

**Expected:** Every step works without a reload; the home page re-colours when you tap Celebrating; the sign-up confirms; going back to the planner shows your shaped day.

### G2. A returning guest · 2 min · guest
**Steps:** Do G1, close the browser completely, come back an hour later through the home page.

**Expected:** Graduation → Plan your day shows the plan as you left it (6 people, Sunday, Riverside lunch).

### G3. Talk only · 3 min · guest
**Steps:** In the lake day planner, without tapping the day: "we're eight", "next Sunday", "move lunch to 3pm", "skip the transfer".

**Expected:** Each reply in turn; 8 people, next Sunday, lunch 15:00, no transfer, a full total with a price each.

### G4. Escaping, coming soon · 2 min · guest
**Steps:** Home → **Escaping** → a coming-soon postcard (Wellness reset) → sign up → then type `/plan/wellness-reset`.

**Expected:** Sign-up works; the planner says it can't plan this one yet.

### G5. The day changes under the guest · 3 min · guest
**Steps:** With a shaped lake day open on your phone: on a laptop, close the cruise for that date (F9) and unpublish a meal you added (E9). Reload the phone.

**Expected:** "Closed that day" with the banner, the meal taken out with its note, the rest priced. Put both back.

### G6. Two occasions in one sitting · 2 min · guest
**Steps:** Plan the lake day for Sat 12 Dec, then the romantic weekend for Sat 19 Dec, then back to the lake day.

**Expected:** Each keeps its own date, group and changes.

### G7. From an experience page · 2 min · guest
**Steps:** Home → Near you → **Island cruise on the Volta** → back → Lake day-out → Plan your day.

**Expected:** No dead ends; the cruise price on its page matches P in the planner.

## H. Phones, accessibility and the back office

**Screens**

### H1. A small phone (or Chrome's device view at iPhone SE size) · 2 min · guest
**Steps:** A small phone (or Chrome's device view at iPhone SE size).

**Expected:** Nothing cut off sideways; the pass's When and Who fit; scrolling to the bottom shows "Times are my suggestion…" above the bar, not hidden behind it.

### H2. Turn the phone sideways · 2 min · guest
**Steps:** Turn the phone sideways.

**Expected:** Still usable; the bar doesn't cover most of the screen.

### H3. Phone text size at its largest · 2 min · guest
**Steps:** Phone text size at its largest.

**Expected:** Words wrap, nothing overlaps.

### H4. Phone in dark mode · 2 min · guest
**Steps:** Phone in dark mode.

**Expected:** The planner stays light (only the back office has a dark choice, D303).

### H5. Laptop width · 2 min · guest
**Steps:** Laptop width.

**Expected:** A centred column; the bar spans the screen with its contents centred.

**Without a mouse or with a screen reader**

### H6. Laptop, keyboard only · 3 min · guest
**Steps:** Laptop, keyboard only: Tab through the page.

**Expected:** A visible outline on the back link, date, −, +, each stop card, the free-time box, Tell me when, the box and the mic. Enter on a card opens its sheet; Tab stays inside it; Escape closes it.

### H7. TalkBack (Android) or VoiceOver (iPhone) · 2 min · guest
**Steps:** TalkBack (Android) or VoiceOver (iPhone).

**Expected:** A card reads like "Riverside lunch, 15:30. Move, swap or remove, button"; the bar reads "2 of 3 stops priced"; replies like "Moved riverside lunch to 15:00." are spoken after a change.

### H8. Turn on Reduce motion (phone accessibility settings) · 2 min · backoffice
**Steps:** Turn on Reduce motion (phone accessibility settings).

**Expected:** The mic doesn't pulse and the sheet appears without sliding up.

**Back office**

### H9. On Riverside dinner, turn This rate is an estimate back on and tap… · 3 min · guest
**Steps:** On Riverside dinner, turn **This rate is an estimate** back on and tap **Save and publish**.

**Expected:** Refused; the Publishing panel lists "The rate is still marked as an estimate"; it stays published as before. Turn the estimate off again.

### H10. Unpublish Riverside dinner, wait 10 minutes · 2 min · guest
**Steps:** Unpublish Riverside dinner, wait 10 minutes.

**Expected:** It's gone from Near you, from the swap list in the planner, and its `/experiences/afrikiko-riverside-dinner` page says not found. **Save and publish** brings it back (within 10 minutes).

### H11. Sign out and open /admin/senchi/catalogue · 2 min · backoffice
**Steps:** Sign out and open `/admin/senchi/catalogue`.

**Expected:** Sent to sign in; no catalogue shown.

### H12. The foot of the page, with a bar in the way · 4 min · guest
**Steps:** On a phone open `/plan/lake-day-out` and scroll to the very end. Do the same on `/plan/lake-day-out/ideas`, then on a plan you share with a group. Repeat the first on a laptop.

**Expected:** Every link at the foot (Get the app, Help, Privacy, Terms, Data and motion, Staff sign in) shows whole, above the bar at the bottom, and opens when tapped. On `/help`, which has no bar, there is no extra empty room at the foot.

## I. Fixes from your 1 Dec report (PRs #184, #185, #186)

Run these once all three are merged and deployed. B7 and B10 change: trips now show their nights and the day you leave (I4, I6).

**Planner (#184)**

### I1. Laptop: click anywhere on When · 2 min · guest
**Steps:** Laptop: click anywhere on **When**.

**Expected:** The calendar opens (B2's failure).

### I2. Look at the − and + on the pass · 2 min · guest
**Steps:** Look at the − and + on the pass.

**Expected:** Both sit in the middle of their circles.

### I3. Lake day · 2 min · guest
**Steps:** Lake day.

**Expected:** Each movable card shows a hand at its top right, and the hint reads "Hold the ✋ and drag to change its time." Dragging by the hand works as in C14.

### I4. Romantic weekend, Sat 12 Dec · 4 min · guest
**Steps:** Romantic weekend, Sat 12 Dec.

**Expected:** The pass says "Your trip" with When, Who and **Nights 2**. Day: 07:00 transfer · drive · **10:00** Cruise on the Volta · **15:00** "3.5 hours free" · **18:30** Riverside dinner **GH₵1,174** · **20:00** Two nights with breakfast · **20:00** "2 nights", Sat 12 Dec to Mon 14 Dec · **Mon 14 Dec, the day you leave** · **11:00** Check out and drive back to Accra · **12:30** Home in Accra.

### I5. Tap Nights + once, then − twice · 3 min · guest
**Steps:** Tap Nights **+** once, then **−** twice.

**Expected:** 3 nights runs to Tue 15 Dec ("Tue 15 Dec, the day you leave"); 1 night reads "The night" and leaves Sun 13 Dec. Nights stop at 1 and 14.

### I6. Funeral weekend, Sat 12 Dec · 3 min · guest
**Steps:** Funeral weekend, Sat 12 Dec.

**Expected:** Nights 2; 09:00 Transport to and from the venue · 14:00 Rooms for the family · "2 nights" · Mon 14 Dec, the day you leave · **11:00 Check out** (no drive: it isn't a transfer from Accra).

### I7. Occasion pages · 2 min · guest
**Steps:** Occasion pages.

**Expected:** Romantic weekend, Funeral weekend and Business trip say **Plan your trip**; Lake day-out, Team day out and Graduation say **Plan your day**.

### I8. Lake day, Wed 16 Dec · 4 min · guest
**Steps:** Lake day, Wed 16 Dec.

**Expected:** The cruise card is red: "Closed on Wednesday 16 December. I can't book it that day.", no hand, with **Change the day** (opens the calendar) and **Remove it**. Tap the card: no Earlier or Later, only Change the day, swaps and Remove. Type `cruise at 2pm`: "Island cruise on the Volta is closed on Wednesday 16 December, so a new time won't help. Change the day, swap it or remove it."

### I9. Still Wed 16 Dec, tap "An hour free" (15:45) · 3 min · guest
**Steps:** Still Wed 16 Dec, tap "An hour free" (15:45).

**Expected:** "Nothing I can book fits an hour yet…" and a box ("A massage, kayaking, a nap…"). Type `kayaking`, **Keep it**: "Noted for 15:45: "kayaking". I'll pass it to your host when you book." and "Your wishes for your host" under the day, with Remove. Reload: still there.

### I10. Sat 12 Dec, remove lunch, tap "2 hours free" · 2 min · backoffice
**Steps:** Sat 12 Dec, remove lunch, tap "2 hours free".

**Expected:** The lunches listed, and below them the box with "Or tell me something else".

**Catalogue (#185)**

### I11. Unpublish Riverside dinner in the back office, then reload the home… · 2 min · backoffice
**Steps:** Unpublish Riverside dinner in the back office, then reload the home page straight away.

**Expected:** Gone from Near you on that very reload, no 10-minute wait. Publish it again: back on the next reload.

### I12. On the cruise's Schedule, add Sat and Sun, 10:00, 14:00, 20 places… · 3 min · guest
**Steps:** On the cruise's Schedule, add Sat and Sun, `10:00, 14:00`, 20 places again.

**Expected:** Before you tap, a red line "That rule is already there (Sat, Sun · 10:00, 14:00 · 20 places)." and Add rule greyed out. Then delete the duplicate you made earlier, so one rule is left.

### I13. Pick only Sat, 11:00 · 2 min · guest
**Steps:** Pick only Sat, `11:00`.

**Expected:** "Sat already has a rule for those dates (…). Remove that one first, or give this one dates that don't overlap."

### I14. Open /experiences/dodi-island-cruise · 3 min · guest
**Steps:** Open `/experiences/dodi-island-cruise`.

**Expected:** "When it runs: **Weekends at 10:00 and 14:00**", "Not running on Sat 26 Dec.", no places. Switch on **Show guests how many places each departure has**, reload: "…, 20 places each time" and "Sun 27 Dec: 3 places only." Switch it off again.

**Guest site (#186)**

### I15. Home on phone and laptop · 2 min · guest
**Steps:** Home on phone and laptop.

**Expected:** Near you's first card lines up with the "Near you" heading, and still scrolls sideways.

### I16. Home tabs · 2 min · guest
**Steps:** Home tabs.

**Expected:** **Events** (Funeral weekend, Diaspora homecoming) where Family occasions was.

### I17. Lake day-out page → "Not quite right?" → Tell me in your own words · 3 min · guest
**Steps:** Lake day-out page → "Not quite right?" → **Tell me in your own words**.

**Expected:** The box opens right there with the cursor in it; `a party for our anniversary` answers on the same page, and Lake day-out isn't suggested.

### I18. Open /anything-wrong · 2 min · backoffice
**Steps:** Open `/anything-wrong`.

**Expected:** The lost-boat page: "This page drifted downstream.", Back to the start, See the occasions, and a Tell me box that answers there. Signed in, `/admin/senchi/nothing` also shows **Back office**.

### I19. Turn on Reduce motion and open the 404 · 2 min · guest
**Steps:** Turn on Reduce motion and open the 404.

**Expected:** The boat and the water stand still.

## J. Changing a time (PR #188)

After #188, Earlier and Later are gone: C2, C3 and C4 become J4 and J5. Lake day, Sat 12 Dec, 2 people, Start over.

### J1. Clear the site's data (or use a private tab) and open the lake day · 3 min · guest
**Steps:** Clear the site's data (or use a private tab) and open the lake day.

**Expected:** A dark callout on the cruise: "Changing a time? Hold the hand and drag, or tap the time on the left." with a hand that presses and slides. Tap **Got it**, reload: it doesn't come back.

### J2. In a fresh private tab, drag a stop instead of tapping Got it · 2 min · guest
**Steps:** In a fresh private tab, drag a stop instead of tapping Got it.

**Expected:** The callout goes as you start, and doesn't come back on reload.

### J3. Look at the times on the left · 2 min · guest
**Steps:** Look at the times on the left.

**Expected:** The cruise's 10:00 and lunch's 15:30 have a dotted underline and a small chevron; the transfer's 07:00 and Home's 18:30 don't.

### J4. Tap lunch's 15:30 · 3 min · guest
**Steps:** Tap lunch's **15:30**.

**Expected:** The sheet opens at "Start at" with 12:00 to 15:30 in a row, 15:30 filled; 12:00 to 14:30 carry a red dot; under the row: "doesn't fit as well; I'll say why if you pick it." Tap **15:00**: lunch 15:00, "Your time", no red, "Moved riverside lunch to 15:00."

### J5. In the same sheet tap 12:00 · 3 min · guest
**Steps:** In the same sheet tap **12:00**.

**Expected:** "Moved riverside lunch to 12:00. Heads up: Starts before island cruise on the Volta ends at 15:00", and the card turns red. Then tap **15:30** (now tagged "my pick"): back to my suggestion, no "Your time" tag.

### J6. Tap the cruise's 10:00 · 3 min · guest
**Steps:** Tap the cruise's **10:00**.

**Expected:** Only **10:00** and **14:00**, with "The times Dodi World runs". 14:00 has a red dot (home 22:30). Pick it: "… Heads up: That gets you home at 22:30. I'd start earlier or drop a stop."

### J7. Hold the cruise's hand and drag down a little · 3 min · guest
**Steps:** Hold the cruise's hand and drag down a little.

**Expected:** A bubble by your finger: **10:30** and "This starts at 10:00 or 14:00 only" in red; a dashed outline where the cruise was. Drag back to 10:00: "Drag up for earlier, down for later." Let go at 10:00: nothing changes.

### J8. Remove the cruise, then drag lunch down to 13:00 · 2 min · guest
**Steps:** Remove the cruise, then drag lunch down to 13:00.

**Expected:** The bubble says "Fits. Let go to move it here."; let go: lunch at 13:00.

### J9. Laptop, keyboard only · 2 min · guest
**Steps:** Laptop, keyboard only: Tab to the 10:00 time button, press Enter.

**Expected:** The sheet opens with focus on 10:00; Tab to 14:00, Enter picks it; Escape closes.

### J10. Screen reader on the sheet's chips · 2 min · guest
**Steps:** Screen reader on the sheet's chips.

**Expected:** E.g. "14:00, That gets you home at 22:30…" and "15:30, now, my suggestion".

### J11. Wed 16 Dec (cruise closed) · 2 min · guest
**Steps:** Wed 16 Dec (cruise closed).

**Expected:** The cruise's time is plain text, not a button; no hand; its sheet has no Start at row.

## K. Ask a person, what's included, what happens next (#189 to #192)

After the pull request for #189 to #192 is merged and live. Test data first (K0), then a phone and a laptop.

### K0. Back office → Catalogue → Products → Island cruise on the Volta (Dodi… · 2 min · backoffice
**Steps:** Back office → Catalogue → Products → Island cruise on the Volta (Dodi World). Included, one per line: Life jackets / A guide on board / Lunch on the island. Not included: Drinks / Tips. Save.

**Expected:** "Saved".

### K1. Phone, home page · 2 min · guest
**Steps:** Phone, home page.

**Expected:** Top right, a white pill with a green WhatsApp mark and **Ask a person**; the Occasions link is hidden. On a laptop: **Occasions** then **Ask a person**.

### K2. On the planner for the lake day, tap Ask a person · 3 min · sysadmin
**Steps:** On the planner for the lake day, tap **Ask a person**.

**Expected:** WhatsApp opens (the app on a phone, WhatsApp Web on a laptop) on a chat with +233 24 270 6972 and the message ready, not sent: "Hi! I have a question about this page: https://senchi-experiences-production.up.railway.app/plan/lake-day-out".

### K3. Do the same from the lake day's occasion page,… · 2 min · guest
**Steps:** Do the same from the lake day's occasion page, /experiences/dodi-island-cruise, /privacy and a page that doesn't exist (/nowhere).

**Expected:** The button on every one, the message naming that page's address; on /nowhere the lost boat and the button.

### K4. Planner, lake day, tap the island cruise · 2 min · guest
**Steps:** Planner, lake day, tap the island cruise.

**Expected:** Under "I've put this at 10:00, ending about 15:00." a grey box: **Included:** Life jackets, A guide on board, Lunch on the island; then in grey **Not included:** Drinks, Tips.

### K5. Tap the return transfer, or any stop with nothing in either box · 2 min · guest
**Steps:** Tap the return transfer, or any stop with nothing in either box.

**Expected:** No grey box.

### K6. Back office: remove Tips from the cruise's Not included, save · 2 min · backoffice
**Steps:** Back office: remove Tips from the cruise's Not included, save. Reload the planner straight away and tap the cruise.

**Expected:** **Not included:** Drinks (no waiting for the change).

### K7. Open /experiences/dodi-island-cruise · 2 min · guest
**Steps:** Open /experiences/dodi-island-cruise.

**Expected:** **Included** and **Not included** right under the four price boxes, above **When it runs**.

### K8. Planner, scroll to the end of the day · 4 min · guest
**Steps:** Planner, scroll to the end of the day.

**Expected:** Under "Times are my suggestion; each partner confirms theirs." a line, then **What happens when you book**, "You pay by mobile money or card, and each partner confirms their part. I send the plan and every contact on WhatsApp." and in grey "Nothing to pay yet. The price you see has no booking fee on top."

### K9. Remove every stop · 2 min · guest
**Steps:** Remove every stop.

**Expected:** The What happens note goes; "Your day is empty. Start over with my plan." stays. Start over: the note comes back.

### K10. Phone, planner for the funeral weekend (two nights) · 3 min · guest
**Steps:** Phone, planner for the funeral weekend (two nights).

**Expected:** The hour labels on the left, the boarding pass stub's small labels and the time tags are a touch larger than before and nothing is cut off or wraps oddly; the night rows still fit; no sideways scrolling.

### K11. Phone, home and occasion pages · 2 min · guest
**Steps:** Phone, home and occasion pages.

**Expected:** No text smaller than the occasion postcards' small lines; nothing overlaps the header's Ask a person pill.

## L. Photos (#193)

After the photos pull request is merged and live. Nothing to set up: the deploy gives Senchi Retreat's products stock photos from Unsplash. Assumes the three Afrikiko meals and the island cruise are published (section 0).

### L1. Phone, home page, Near you · 3 min · guest
**Steps:** Phone, home page, Near you.

**Expected:** Each card shows a photo instead of the lake drawing. Riverside lunch: jollof with grilled fish. Celebratory riverside lunch: a bowl of rice and stew. Riverside dinner: tables beside a river. Island cruise: a person in a wooden boat on a calm lake.

### L2. Lake day occasion page, Your day · 2 min · guest
**Steps:** Lake day occasion page, Your day.

**Expected:** Tickets 2 (cruise) and 3 (Riverside lunch) have a small square photo on the right; ticket 1 (the transfer, still a draft) has none.

### L3. Planner, lake day · 2 min · guest
**Steps:** Planner, lake day.

**Expected:** The cruise and lunch cards have a square photo left of the name; the transfer card has none; the hand still sits top right and drags as before.

### L4. Tap the cruise · 3 min · guest
**Steps:** Tap the cruise.

**Expected:** A wide boat photo at the top of the sheet, then "Experience, 10:00" and the name. Under "Or swap for", options with a photo show a small square (e.g. Resort day pass, once published); options without one show none.

### L5. Open /experiences/dodi-island-cruise · 2 min · guest
**Steps:** Open /experiences/dodi-island-cruise.

**Expected:** The boat photo large at the top, a smaller painted boat on a beach below it, and "Photos: Ato Aikins on Unsplash (stock photo); orva studio on Unsplash (stock photo)".

### L6. Back office → Catalogue → Products → Riverside dinner · 4 min · backoffice
**Steps:** Back office → Catalogue → Products → Riverside dinner.

**Expected:** A Photos card with one photo: "Cover: Restaurant tables set beside a flowing river" and the credit. Paste link http://example.com/a.jpg, What it shows "Test", **Add photo**. Expect, in red: "Photo 2: use a full https:// link". Change it to https://example.com/a.jpg and clear What it shows. Expect: "Photo 2: say what the photo shows (3 to 200 characters)".

### L7. Link https://images.unsplash.com/photo-1691958040404-3d3a0134dec4,… · 3 min · guest
**Steps:** Link https://images.unsplash.com/photo-1691958040404-3d3a0134dec4, What it shows "People sitting on a dock by a river", **Add photo**.

**Expected:** It appears second with **Make cover**, and "Save to keep the photo changes." Tap **Make cover**, then **Save**. Expect: "Saved"; the dock photo is now "Cover:". Open the home page at once: the dinner card shows the dock.

### L8. Back on Riverside dinner, Remove both photos, Save · 2 min · guest
**Steps:** Back on Riverside dinner, **Remove** both photos, **Save**.

**Expected:** The home card shows the lake drawing. After the next deploy (any merge into develop), it still shows the lake drawing: removed photos stay removed.

### L9. Save any other product without touching its photos (e.g · 2 min · guest
**Steps:** Save any other product without touching its photos (e.g. change the cruise's meeting point and save).

**Expected:** Its photos are unchanged everywhere.

### L10. Phone with slow internet (Chrome DevTools → Network → Slow 3G, on a… · 2 min · guest
**Steps:** Phone with slow internet (Chrome DevTools → Network → Slow 3G, on a laptop). Open the home page.

**Expected:** The page and its text appear first; photos fill in after, and nothing jumps as they arrive.

### L11. Screen reader on /experiences/dodi-island-cruise · 3 min · guest
**Steps:** Screen reader on /experiences/dodi-island-cruise.

**Expected:** The cover is read as "A person in a wooden boat gliding along a calm lake fringed with green". On Near you cards and planner stops the photos are skipped (the name is read once).

## M. Who runs this (#194)

After the Who runs this pull request is merged and live. Nothing to set up; M2 changes Dodi World's dates and M3 puts them back.

### M1. Open /experiences/dodi-island-cruise · 3 min · guest
**Steps:** Open /experiences/dodi-island-cruise.

**Expected:** Under Included / Not included, a grey box **Who runs this**: "**Dodi World**, boat cruises" (the name links to Dodi World's page), then "I tried it in person in \<the month you marked it tested>." and "Their operator's licence is on file." No insurance line yet.

### M2. Back office → Catalogue → Partners → Dodi World · 2 min · backoffice
**Steps:** Back office → Catalogue → Partners → Dodi World: Licence expires 30/06/2027, Insurance expires 31/01/2027, **Save**. Reload the cruise page.

**Expected:** "Their operator's licence is on file, valid until June 2027." and "They're insured until January 2027."

### M3. Set Licence expires to 01/12/2026 (in the past), Save, reload · 3 min · guest
**Steps:** Set Licence expires to 01/12/2026 (in the past), **Save**, reload.

**Expected:** In red with a warning mark, "The licence I have on file has run out. I'm checking the renewal and will confirm it before you pay." Set it back to 30/06/2027 and save: the green line returns.

### M4. Clear Insurance expires, Save, reload · 2 min · guest
**Steps:** Clear Insurance expires, **Save**, reload.

**Expected:** The insurance line is gone; the rest stays.

### M5. Open /experiences/afrikiko-riverside-lunch · 2 min · guest
**Steps:** Open /experiences/afrikiko-riverside-lunch.

**Expected:** "**Afrikiko Riverfront**, restaurant" and the tried-in-person line; no licence line (meals don't need one).

### M6. Open /partners/dodi-world · 2 min · guest
**Steps:** Open /partners/dodi-world.

**Expected:** "Boat cruises" above the name, as before.

## N. Pounds, dollars and euros (#195)

After the approximate prices pull request is merged and live. On a laptop in Chrome. To pretend to be abroad: DevTools (F12) → ⋮ → More tools → **Sensors** → Location: **Locale** box, type the code, then reload the page (keep DevTools open). The rate changes daily, so the amounts are "about": check them against Google's GHS rate, within about 5%.

### N1. Open /api/fx · 2 min · guest
**Steps:** Open /api/fx.

**Expected:** JSON with `GBP`, `USD` and `EUR`, each a number below 1, and an `updated` date from today or yesterday.

### N2. Locale en-GB, home page · 2 min · guest
**Steps:** Locale **en-GB**, home page.

**Expected:** Each Near you price ends with "(about £…)"; for GH₵352 a person, about 352 × today's GHS→GBP rate, as a whole number.

### N3. Still en-GB, /experiences/dodi-island-cruise · 2 min · guest
**Steps:** Still en-GB, /experiences/dodi-island-cruise.

**Expected:** The Price box has a second, lighter line "about £…".

### N4. Still en-GB, the lake day planner · 2 min · guest
**Steps:** Still en-GB, the lake day planner.

**Expected:** The line under the meter ends "That's about £…; you pay in cedis". Change Who from 2 to 4: the amount roughly doubles.

### N5. Locale en-US · 2 min · guest
**Steps:** Locale **en-US**.

**Expected:** The same places show "about $…". Locale **fr-FR**: "about €…".

### N6. Locale en-GH (or clear the box if your Chrome is set to English… · 2 min · guest
**Steps:** Locale **en-GH** (or clear the box if your Chrome is set to English (Ghana)).

**Expected:** No "about" amounts anywhere, and DevTools → Network shows no request to /api/fx.

### N7. Any guest page, scroll to the bottom · 2 min · guest
**Steps:** Any guest page, scroll to the bottom.

**Expected:** "Prices are in Ghana cedis. Pounds, dollars and euros are a guide: Rates By Exchange Rate API", the last words linking to exchangerate-api.com.

### N8. Phone at 360 px with en-GB · 2 min · guest
**Steps:** Phone at 360 px with en-GB.

**Expected:** The Near you card's price line wraps neatly onto two lines at most and nothing overflows.

## O. Two doors: Experiences and Stays (#196)

After the two doors pull request is merged and live. "This weekend" is the coming Friday and Saturday nights, or what is left of them; check the dates against your calendar. Prices below come from running the code with the test data in O0.

**Test data**

### O0. Back office → Catalogue → Partners → Launch lodge · 4 min · backoffice
**Steps:** Back office → Catalogue → Partners → **Launch lodge**: rename it **Volta Test Lodge**, save. Then Products → **Night with breakfast**: net rate **800**, markup **15**, Max guests **2**, say why the price changes if it asks (two-step sign-in on), turn off "This rate is an estimate", turn on rate in writing and terms on file, **Mark tested today**, **Save and publish**.

**Expected:** Guest price **GH₵939**, published. (If it says the partnership is not active, make it active on the partner's page first.)

**The doors**

### O1. Phone, home page · 3 min · guest
**Steps:** Phone, home page.

**Expected:** Under the header, two doors: **Experiences** (filled) and **Stays**. Laptop: the doors sit in the middle of the header, with Occasions and Ask a person on the right. At 768 px wide (DevTools), still in the header.

### O2. Laptop, open /experiences/dodi-island-cruise · 2 min · guest
**Steps:** Laptop, open /experiences/dodi-island-cruise.

**Expected:** The doors in the header, neither filled. Click **Stays**: the address becomes /stays and Stays is filled.

### O3. Home (Experiences), scroll down · 3 min · guest
**Steps:** Home (Experiences), scroll down.

**Expected:** Near you does **not** list Night with breakfast; a green **Make it a night?** card shows Night with breakfast, Volta Test Lodge, **GH₵939 a night**, and **See stays for your dates**, which opens the Stays door.

### O4. The Escaping occasions now include A stay at Senchi · 2 min · guest
**Steps:** The Escaping occasions now include **A stay at Senchi**.

**Expected:** Its page opens, and the button reads **Plan your trip**.

**The Stays door**

### O5. Open the Stays door · 3 min · guest
**Steps:** Open the Stays door.

**Expected:** "Where to, and when?", one box with Senchi and the Volta, this weekend's days, "2 nights, 2 guests" and **Change**, the heading "Fri \<date> to Sun \<date+2>", and the card **Night with breakfast**, Volta Test Lodge, **GH₵1,878 for 2 nights, 2 of you**. On a Saturday the weekend has one night left: "1 night", GH₵939.

### O6. Under the card · 2 min · guest
**Steps:** Under the card.

**Expected:** "Open on Saturday" lists **Island cruise on the Volta, 10:00**, the published meals (Riverside lunch, Celebratory riverside lunch, Riverside dinner) and any other published day out, each with a +.

### O7. Two nights, then three people · 3 min · guest
**Steps:** Tap the line, type `two nights from saturday`, **Show stays**. Open it again, tap **+** beside Who's coming, **Show stays**. Then the same for one night and 2 people.

**Expected:** The heading becomes "Sat … to Mon …" and the price **GH₵1,878 for 2 nights, 2 of you**; with three, **GH₵3,756 for 2 nights, 3 of you** (two rooms); then GH₵939.

### O8. A midweek escape · 2 min · guest
**Steps:** Tap the line, then the answer under **Midweek escape**, then **Show stays**.

**Expected:** Tuesday to Thursday, 2 nights. The cruise is gone from the list (it runs at weekends); the meals stay.

### O9. Pick a date: 26/12/2026 (the cruise is closed that day, from 0.4) · retired
The date chip went with the sheet (#827): AS15 to AS19 take its place.

### O10. A day already gone · 2 min · guest
**Steps:** Open the sheet, tap **Pick dates**, scroll up to a grey day and tap it. Then type an old date in the address: `/stays?date=2020-01-01`.

**Expected:** Nothing changes in the sheet; the grey days can't be picked. The address with an old date shows this weekend.

### O11. This weekend, 1 night, 2 of you · 2 min · guest
**Steps:** This weekend's Saturday night alone (the second answer), 2 of you. Tap **Island cruise** and **Riverside dinner** (each gets a tick).

**Expected:** The button reads **Make it a trip with 2 things**. Tap it.

### O12. The planner for A stay at Senchi, the address with no ?… on the… · 4 min · guest
**Steps:** Carry on from O11.

**Expected:** The planner for **A stay at Senchi**, the address with no ?… on the end, When = that Saturday, Who 2, Nights 1, and "Here's your trip: night with breakfast, plus island cruise on the Volta and riverside dinner. Shape it however you like." The day: cruise **10:00**, **3.5 hours free** at 15:00, Riverside dinner **18:30**, Night with breakfast **20:00**, the night row, then the next day **Check out 11:00**. Total **GH₵2,817 for 2, GH₵1,409 each** (704 + 1,174 + 939).

### O13. Reload the planner · 2 min · guest
**Steps:** Reload the planner.

**Expected:** The same trip (saved on the phone), not the occasion's starting plan.

**Stay the night**

### O14. Lake day planner · 3 min · guest
**Steps:** Lake day planner: tap Riverside lunch, **Swap** for Riverside dinner.

**Expected:** Home in Accra **21:30** in red, and under the day a green **Or stay the night?** with Night with breakfast, Volta Test Lodge, GH₵939 a night. Tap **Keep it a day**: it goes (back after a reload).

### O15. Tap Stay the night · 3 min · guest
**Steps:** Tap **Stay the night**.

**Expected:** "Added night with breakfast. You drive home after breakfast instead.", Nights 1 on the pass, and the next day "Check out and drive back to Accra" at **11:00** and Home in Accra **12:30**. The total adds GH₵939. **Undo** takes it back off.

**No stays published**

### O16. Unpublish Night with breakfast · 3 min · guest
**Steps:** Unpublish Night with breakfast.

**Expected:** The Stays door says "I'm still signing lodges up." with Ask a person and a link to experiences; the home has no Make it a night; the lake day planner offers no night. Publish it again afterwards.

### O17. Three When chips on a phone · retired
The When chips went with the sheet (#827): AS11.

### O18. Cancel the calendar · retired
The date chip went with the sheet (#827): AS10.

### O19. Make it a night, without the lake · 2 min · guest
**Steps:** On the home page find the green **Make it a night?** card. Then open `/plan/lake-day-out` and read the green card under the day, and any free time in it.

**Expected:** Home: "Days out end late. Stay over, and take the next morning slowly." Planner: "Stay over and go back after breakfast.", or "Sleep nearby instead of driving home in the dark, and go back after breakfast." when the day ends late. Free time says "Time to slow down, or tap to add something." None of them says "by the lake" or "by the water".

## P. More stays (#203)

After #202 (two doors) and #204 (test lodges) are merged and live. The deploy adds three made-up lodges, each with a published stay: Test lodge: Riverside Rooms, Hilltop Chalets and Lakeside Guesthouse. Prices below come from running the quote engine; GH₵939 is the stay you published in O0.

### P1. Stays door, Fri 11 Dec 2026, 2 nights, 2 people · 3 min · guest
**Steps:** Stays door, in the sheet choose **Fri 11 Dec 2026** (any Friday once that has passed), 2 nights, 2 people.

**Expected:** Four stays, all free: Night with breakfast **GH₵1,878**, Riverside room with breakfast **GH₵1,526**, Hilltop chalet for four **GH₵3,286**, Family room for three **GH₵2,112**, each "for 2 nights, 2 of you".

### P2. Change to Sat 12 Dec, still 2 nights · 3 min · guest
**Steps:** Change to **Sat 12 Dec**, still 2 nights.

**Expected:** The chalet card says in red "Not open on one of these nights. Try other dates." with no Make it a trip (it opens Friday and Saturday nights only). The other three are unchanged.

### P3. Sat 12 Dec, 1 night · 2 min · guest
**Steps:** Sat 12 Dec, **1 night**.

**Expected:** The chalet is back, **GH₵1,643 for 1 night, 2 of you**.

### P4. Sat 12 Dec, 1 night, Who 9 · 3 min · guest
**Steps:** Sat 12 Dec, 1 night, Who **9**.

**Expected:** The chalet says "Full on Saturday. Try other dates." (9 people need 3 chalets; there are 2). The others: Night with breakfast **GH₵4,695** (5 rooms), Riverside room **GH₵3,815** (5 rooms), Family room **GH₵3,168** (3 rooms).

### P5. Pick Wed 30 Dec, 2 nights, Who 2 · 2 min · guest
**Steps:** Pick **Wed 30 Dec**, 2 nights, Who 2.

**Expected:** The Family room says "Not open on one of these nights" (it closes 31 Dec). With 1 night it's free (GH₵1,056).

### P6. Pick Tue 15 Dec, 1 night · 2 min · guest
**Steps:** Pick **Tue 15 Dec**, 1 night.

**Expected:** The chalet "Not open on Tuesday"; the others free; the cruise isn't in the list under each stay (weekends only).

### P7. Each test stay's page (tap its name) · 2 min · guest
**Steps:** Each test stay's page (tap its name).

**Expected:** Photo at the top, Included and Not included, and **Who runs this** naming the test lodge with "I tried it in person in December 2026."

### P8. Back office → Catalogue → Products · 2 min · backoffice
**Steps:** Back office → Catalogue → Products.

**Expected:** The three test stays are there, published, each with its photo. Unpublish the Riverside room: it disappears from the Stays door at once. Publish it again.

## Q. Trips day by day (#201)

After #204 (test lodges) and the day-by-day pull request are merged and live. These use the Test lodge: Hilltop Chalets stay from section P. The times and totals come from running the planner's code.

**The Stays door, by day**

### Q1. Stays door, Fri 11 Dec 2026, 2 nights, 2 people · 3 min · guest
**Steps:** Stays door, in the sheet choose **Fri 11 Dec 2026** (any Friday once that has passed), 2 nights, 2 people.

**Expected:** On the Hilltop chalet card expect three groups: "Open on Friday", "Open on Saturday", "Open on Sunday, the day you leave". **Island cruise on the Volta, 10:00** shows under Saturday and Sunday only (it runs at weekends); the meals show under all three.

### Q2. Keep Riverside dinner under Friday, Island cruise under Saturday and… · 3 min · guest
**Steps:** Keep **Riverside dinner** under Friday, **Island cruise** under Saturday and **Celebratory riverside lunch** under Sunday.

**Expected:** **Make it a trip with 3 things**. Now tap the cruise under Sunday: Saturday's tick moves to Sunday, still 3 things. Tap it under Saturday again.

**The planner, by day**

### Q3. Tap Make it a trip · 4 min · guest
**Steps:** Tap **Make it a trip**.

**Expected:** "Here's your trip: hilltop chalet for four, plus island cruise on the Volta, riverside dinner and celebratory riverside lunch. Shape it however you like." The day: Riverside dinner **18:30**, Hilltop chalet for four **20:00**, The night; **Sat 12 Dec**: cruise **10:00**, Another night; **Sun 13 Dec, the day you leave**: Check out **11:00**, Celebratory riverside lunch **12:00**, The end of your trip **13:30**. Total **GH₵6,220 for 2** (1,174 + 3,286 + 704 + 1,056).

### Q4. Tap the cruise · 3 min · guest
**Steps:** Tap the cruise.

**Expected:** A **Which day** row: Fri 11 Dec, **Sat 12 Dec** (pressed), Sun 13 Dec "you leave". Tap **Sun 13 Dec**. Expect: "Moved island cruise on the Volta to Sun 13 Dec, the day you leave." Saturday becomes **9 hours free**; Sunday: lunch 12:00, cruise **14:00**, The end of your trip **19:00**. Same total.

### Q5. Tap Saturday's 9 hours free · 3 min · guest
**Steps:** Tap Saturday's **9 hours free**.

**Expected:** A list of what fits, without the cake or set-up (they need a stop to go with). Add **Riverside lunch**. Expect: "Added riverside lunch to Sat 12 Dec." and lunch at **12:00** on Saturday.

### Q6. Reload · 2 min · guest
**Steps:** Reload.

**Expected:** The same trip, each stop on its day.

### Q7. Tap the cruise, Which day → Fri 11 Dec · 3 min · guest
**Steps:** Tap the cruise, **Which day** → **Fri 11 Dec**.

**Expected:** The card in red: "Closed on Friday 11 December. I can't book it that day." with **Another day** and **Remove it**. Tap **Another day**, pick Sat 12 Dec: the red goes.

### Q8. Nights − to 1 · 2 min · guest
**Steps:** Nights **−** to 1.

**Expected:** Everything that was on Sunday is now on **Sat 12 Dec, the day you leave**, after Check out 11:00; nothing is lost; the chalet is **GH₵1,643**.

**Occasions with nights**

### Q9. Open the Romantic weekend planner, When Sat 12 Dec (2 nights) · 4 min · guest
**Steps:** Open the Romantic weekend planner, When **Sat 12 Dec** (2 nights).

**Expected:** Transfer 07:00, cruise 10:00, 3.5 hours free, dinner 18:30, the stay 20:00, The night; **Sun 13 Dec**: **9 hours free**, Another night; **Mon 14 Dec, the day you leave**: Check out and drive back to Accra 11:00, Home in Accra 12:30. (Before this change the two nights showed as one row.)

### Q10. Stays door, 1 night, keep nothing, Make it a trip · 2 min · guest
**Steps:** Stays door, 1 night, keep nothing, Make it a trip.

**Expected:** The short form: the stay, The night, then the day you leave with Check out at 11:00 (no free day).

## R. Where you sleep: stays that fit the trip (#207, PR #211)

F2 and F3 cost GH₵704 a night, GH₵880 on Friday and Saturday nights and GH₵1,115 on peak dates (#209, section AN). The amounts here are for the days the planner starts on; on a peak date F2 and F3 cost more.

The planner picks the stay that fits the occasion, the group, the nights and what you tap under the pass (Spend, Feel), and puts Senchi's units together for a group. Senchi's own flats are test listings for now. Every expected result below came from running the code on a fresh database. Use the planner's own date (the next Saturday) unless a test says otherwise; Senchi's units are open every night, so the date doesn't change the results. Prices are for one night unless the test says otherwise.

### R0. Test data, after the PR is merged and develop has deployed · 4 min · guest
**Steps:** Test data, after the PR is merged and develop has deployed. Open the Stays door, 1 night, 2 people.

**Expected:** Seven stays from **Senchi Retreat** besides the test lodges, on a Saturday night (#209, #274): **F1, the big flat** GH₵1,877; **F2, a flat for two**, **F3, a flat for two**, **F4, a quiet flat for two**, **F5a, the garden studio** and **F5b, the deck studio** GH₵880 each; and **F5, the garden suite** GH₵1,525. Each description ends "Test listing; opens 2028."

### R1. One person, quiet, on a budget · 4 min · guest
**Steps:** One person, quiet, on a budget.

**Expected:** Open `/plan/lake-day-out`, tap **−** once so Who is **1**, then tap **Light** and **Quiet**. Under the day expect **Make it a night?** with **F5a, the garden studio**, Senchi Retreat, GH₵880, and "I'd pick this: quiet, sleeps 2, made for this kind of trip." (It says **Or stay the night?** only when the day gets home after 21:00.)

### R2. Tap Stay the night · 2 min · guest
**Steps:** Tap **Stay the night**.

**Expected:** The studio added at check-in, a **Nights 1** control on the pass, the drive home moved to the next morning, and the studio's card saying "I picked it: …" with GH₵880.

### R3. A team of 10: open /plan/team-day-out (Who starts at 10) · 3 min · guest
**Steps:** A team of 10: open `/plan/team-day-out` (Who starts at 10).

**Expected:** **Make it a night?** with two cards: **F1, the big flat, for 8** at GH₵1,877 and **F2, a flat for two, for 2** at GH₵880 (a Saturday night), and "I'd pick these: sleeps all 10 between them."

### R4. Tap Stay the night · 3 min · guest
**Steps:** Tap **Stay the night**.

**Expected:** The reply "Added F1, the big flat and F2, a flat for two. You drive home after breakfast instead.", both flats at the same check-in time, F1's card saying "for 8" and F2's "for 2", and the total GH₵2,757 so far for 10 (the partner stops are still to confirm).

### R5. Tap F1's card · 4 min · guest
**Steps:** Tap F1's card.

**Expected:** In the sheet expect "I picked it: sleeps all 10 between them, the lowest price that fits." and **Other places that sleep all of you**, starting with F1 and F3, F1 and F4, F1 and F5a, and F1 and F5b (GH₵2,757 in all each), then Riverside room with breakfast (GH₵3,815 in all, "5 rooms sleep all 10") and F1 with F5, the garden suite (GH₵3,402 in all). Nowhere F5 together with F5a or F5b: they are the same rooms (#274).

### R6. Tap F1, the big flat and F3, a flat for two · 3 min · guest
**Steps:** Tap **F1, the big flat and F3, a flat for two**.

**Expected:** The reply "F1, the big flat and F3, a flat for two it is: 8 in F1, the big flat, 2 in F3, a flat for two." Tap F1 again: the sheet now says "Why it fits: …" (not "I picked it"), and the cards no longer say "I picked it".

### R7. Now tap + so Who is 11 · 3 min · guest
**Steps:** Now tap **+** so Who is **11**.

**Expected:** "That stay can't sleep all 11 of you then, so I picked F1, the big flat and F5, the garden suite: sleeps all 11 between them.", two stays (8 and 3) and the total GH₵3,402 so far for 11.

### R8. A stay occasion · 3 min · guest
**Steps:** A stay occasion: open `/plan/romantic-weekend` (2 people, 2 nights).

**Expected:** The reply "For 2, I picked F2, a flat for two: sleeps 2, made for this kind of trip. Tap it to see other places." and F2 at GH₵1,760 (Friday and Saturday nights at GH₵880, #209). The pass still says "Your trip", not "Your version of", and there's no Start over.

### R9. Tap A treat · 2 min · guest
**Steps:** Tap **A treat**.

**Expected:** "For 2, I picked F5, the garden suite: sleeps 6, made for this kind of trip. …" and GH₵3,050 for the 2 nights (Friday and Saturday at GH₵1,525).

### R10. Reload the page · 2 min · guest
**Steps:** Reload the page.

**Expected:** **A treat** still pressed and the garden suite still in the plan.

### R11. Type quiet, on a budget in the box at the foot and send · 3 min · guest
**Steps:** Type **quiet, on a budget** in the box at the foot and send.

**Expected:** **Light** and **Quiet** pressed, **A treat** no longer pressed, and "For 2, I picked F5a, the garden studio: quiet, sleeps 2. …" at GH₵1,760 for the 2 nights: it is the one marked Light.

### R12. Tap Quiet again to clear it · 2 min · guest
**Steps:** Tap **Quiet** again to clear it.

**Expected:** It unpressed and the stay to stay F2 (still the best fit at a light spend).

### R13. On a laptop (wider than 768 px), open /plan/team-day-out · 3 min · guest
**Steps:** On a laptop (wider than 768 px), open `/plan/team-day-out`.

**Expected:** **Spend** (Light, Middle, A treat) and **Feel** (Quiet, Lively) on one row under the pass, the pressed chip filled in the occasion's colour, and each chip reachable with Tab with a visible focus ring.

## S. One button in the talk box (#213, PR #218)

The talk box on the home page (Tell me in your own words) and the planner's change box now have one button: the mic while the box is empty, a send arrow once you type, and a pulsing stop while you talk. Checked in a browser on the production build.

### S1. Open the home page on your phone in Chrome · 2 min · guest
**Steps:** Open the home page on your phone in Chrome.

**Expected:** The box shows only the round orange mic at its end.

### S2. Type Kojo's 30th by the water · 2 min · guest
**Steps:** Type **Kojo's 30th by the water**.

**Expected:** The mic turns into an arrow in the primary colour, with a short turn. There's no second button.

### S3. Tap the arrow (or press Enter on a laptop) · 2 min · guest
**Steps:** Tap the arrow (or press Enter on a laptop).

**Expected:** My suggestions appear under the box, and the arrow stays until you clear the text.

### S4. Clear the text · 2 min · guest
**Steps:** Clear the text.

**Expected:** The arrow turns back into the mic.

### S5. Tap the mic and allow the microphone · 3 min · guest
**Steps:** Tap the mic and allow the microphone.

**Expected:** The button becomes a square stop that pulses, and the line under the box says "Listening. Tap stop when you are done." Say "a quiet weekend for two", then tap stop: the words go in and my suggestions appear.

### S6. Open /plan/lake-day-out · 3 min · guest
**Steps:** Open `/plan/lake-day-out`.

**Expected:** The change box at the foot shows only the mic. Type **6 of us**: the mic becomes an arrow in the occasion's colour. Send it: expect "Done: 6 people. I've priced the day again." and the mic back.

### S7. On a laptop, the same single button on both boxes · 2 min · guest
**Steps:** On a laptop, the same single button on both boxes.

**Expected:** Enter sends.

### S8. In a browser without speech-to-text (Firefox) · 2 min · guest
**Steps:** In a browser without speech-to-text (Firefox).

**Expected:** Only the arrow, greyed while the box is empty, coloured once you type.

### S9. With the keyboard · 2 min · guest
**Steps:** With the keyboard.

**Expected:** Tab to the button and expect a visible ring round it; while typing, the ring goes round the whole box, not a square inside it (home and planner).

### S10. With reduced motion on (phone settings) · 2 min · guest
**Steps:** With reduced motion on (phone settings).

**Expected:** No turn when the icon changes and no pulse while listening; the stop still shows a steady ring.

## T. A studio for two, and minimum nights (#214, #215, PR #219)

A stay can suit fewer than it sleeps (F5b, the deck studio, sleeps four with its sofa bed and suits two), and stays can need a minimum number of nights by arrival day. The new test lodge **Weekend Cabins** (Cabin for two, GH₵939 a night) takes at least 2 nights when you arrive on a Friday or Saturday, and 1 on other days. Every expected result came from running the code. "This weekend" means the coming Saturday.

### T0. Test data, after #211 and this PR are merged and develop has deployed · 4 min · backoffice
**Steps:** Test data, after #211 and this PR are merged and develop has deployed.

**Expected:** In the back office, Catalogue → **Cabin for two**: Max guests 2, **Min nights 1**, and two schedule rules, "Mon, Tue, Wed, Thu, Sun · 14:00 · 3 places" and "Fri, Sat · 14:00 · 3 places · at least 2 nights from these days". Catalogue → **F5b, the deck studio**: Max guests 4, **Best for** 2.

### T1. Stays door, This weekend, 1 night, 4 people · 2 min · guest
**Steps:** Stays door, this weekend's Saturday night alone (the second answer), 4 people.

**Expected:** **F5b, the deck studio**, GH₵880 for 1 night, 4 of you, with "Best for two, tight for four." and Make it a trip (it can be booked).

### T2. Same search · 2 min · guest
**Steps:** Same search for 2 people.

**Expected:** **Cabin for two** says "At least 2 nights when you arrive on a Saturday." with a **Make it 2 nights** button and no price.

### T3. Tap Make it 2 nights · 2 min · guest
**Steps:** Tap **Make it 2 nights**.

**Expected:** The line says 2 nights and the cabin shows GH₵1,878 for 2 nights, 2 of you, with Make it a trip.

### T4. Change to 3 people · 2 min · guest
**Steps:** Change to **3** people.

**Expected:** F5a, the garden studio says "Sleeps up to 2, so it can't take 3 of you."

### T5. Back to 2 people, 2 nights, tap Make it a trip on the cabin · 5 min · guest
**Steps:** Back to 2 people, 2 nights, tap **Make it a trip** on the cabin. The planner says "Here's your trip: cabin for two. Shape it however you like." Now tap **−** on Nights to make it 1.

**Expected:** The reply "Cabin for two takes at least 2 nights from that day. Make it 2 nights, or tap it for other places." The cabin stays in the plan with "At least 2 nights when you arrive on a Saturday. I can't book it for 1 night.", a **Make it 2 nights** button and the pill "More nights needed". I don't swap it for another place.

### T6. Tap Make it 2 nights on the card · 2 min · guest
**Steps:** Tap **Make it 2 nights** on the card.

**Expected:** Nights goes back to 2 and the cabin shows GH₵1,878, 1 room × 2 nights × GH₵939, Open that day.

### T7. On a Sunday to Thursday arrival (pick a Tuesday on the pass), 1 night… · 2 min · guest
**Steps:** On a Sunday to Thursday arrival (pick a Tuesday on the pass), 1 night is fine for the cabin.

**Expected:** No message.

### T8. Open /plan/romantic-weekend (2 people, 2 nights) and tap Light · 3 min · guest
**Steps:** Open `/plan/romantic-weekend` (2 people, 2 nights) and tap **Light**.

**Expected:** "For 2, I picked F5a, the garden studio: sleeps 2. Tap it to see other places." and the stay is GH₵1,760 (Friday and Saturday nights at GH₵880).

### T9. A tight stay names a roomier one · 3 min · guest
**Steps:** Open `/plan/business-trip?stay=senchi-f5b&date=<a Tuesday three weeks ahead>&nights=1&guests=4`.

**Expected:** GH₵704, and the deck studio's card says "F5, the garden suite is GH₵528 more and roomier." and **Take it**. Tap **Take it**: F5 at GH₵1,232 takes its place.

### T10. Without a spend · 2 min · guest
**Steps:** Without a spend.

**Expected:** `/plan/lake-day-out` with 2 people. **Make it a night?** offers **F5a, the garden studio** (GH₵880, a Saturday night), "sleeps 2, made for this kind of trip". With 1 person it offers the same.

### T11. The cabin's own page (/experiences/test-weekend-cabin) · 2 min · guest
**Steps:** The cabin's own page (`/experiences/test-weekend-cabin`).

**Expected:** When it runs lists "Mondays, Tuesdays, Wednesdays, Thursdays and Sundays at 14:00" and "Fridays and Saturdays at 14:00, at least 2 nights when you arrive then".

### T12. Back office · 3 min · backoffice
**Steps:** Back office.

**Expected:** On a stay, set **Min nights** to 3 and save. On the Stays door, for any day with 2 nights, it says "At least 3 nights." with Make it 3 nights. Put it back to 1.

### T13. Back office · 6 min · backoffice
**Steps:** Back office.

**Expected:** Add a rule to a stay for one day with Min nights 2 (dates that don't overlap its other rules). The list shows "… · at least 2 nights from these days". Remove it.

## U. System → Suggestions: tuning the points (#216, PR #220)

The points the planner gives when it picks a stay are now a setting. Sign in as a sys-admin and open **System → Suggestions**. Every expected result below came from running the code with #211 and #219 merged too. Keep the page's own date, the coming Saturday: on a Saturday the Weekend Cabins need 2 nights, so they're left out of 1-night trips.

### U1. The System tabs and the System menu both show Suggestions · 5 min · guest
**Steps:** The System tabs and the System menu both show **Suggestions**.

**Expected:** The page says "Using the defaults: nothing saved yet." The points are: Made for the occasion 3, The occasion's own stay 2, The feel asked for 3, The opposite feel 3, The spend asked for 3, A band cheaper than asked 1, Each band dearer than asked 3, Each empty bed 1, Most empty beds counted 4, Each extra unit put together 1, A unit holding more than it suits 2, The host's own stay 1, Confirms on request 1. The price bands are Light up to 400 and Middle up to 900. **Save** is greyed out.

### U2. Try a trip · 4 min · guest
**Steps:** Try a trip.

**Expected:** A stay at Senchi, 1 night, 2 people, Spend Any, Feel Any. The list reads: 1. F2, a flat for two, +4 points, GH₵880 (a Saturday night; badges "Made for the occasion +3" and "The host's own stay +1"); 2 to 5. F3, F4, F5a and F5b, +4 each; 6. Riverside room with breakfast, +2, GH₵763 ("Confirms on request −1"); 7. F5, the garden suite, +2, GH₵1,525 ("2 empty beds −2").

### U3. Set Spend to Light · 3 min · guest
**Steps:** Set Spend to **Light**. 1.

**Expected:** 1. F5a, the garden studio, +7 points, GH₵880, with badges "Made for the occasion +3", "The spend asked for +3" and "The host's own stay +1"; 2. F2, +1 ("1 band dearer than asked −3").

### U4. Set A unit holding more than it suits to 0 · 3 min · guest
**Steps:** Occasion Business trip, 4 people, Spend Any. Find F5b, the deck studio on its own (GH₵880): −1, with "Tight −2". Now set **A unit holding more than it suits** to **0**.

**Expected:** The list re-ranks without saving: F5b goes to +1, just above F5, the garden suite, also +1 (the same points go to the lower price). The card says "(not saved yet)", a "default 2" hint shows by that box, and **Save** lights up.

### U5. Tap Undo changes · 2 min · guest
**Steps:** Tap **Undo changes**.

**Expected:** The box goes back to 2 and F5b is back at −1.

### U6. Occasion Team day-out, 10 people, Spend Any · 3 min · guest
**Steps:** Occasion Team day-out, 10 people, Spend Any.

**Expected:** Set **Each extra unit put together** to **3**. Riverside room (5 rooms) goes to the top at −1, then F1 and F2, F1 and F3, F1 and F4, F1 and F5a, F1 and F5b at −2 ("1 more unit put together −3"). Set it back to 1: F1 and F2 is first again at 0.

### U7. Save a change · 3 min · sysadmin
**Steps:** Save a change: set A unit holding more than it suits to 3 and tap **Save**.

**Expected:** A "Saved" toast saying "tight: 2 → 3", "Last saved" with the time, and Save greyed out again. In System → Activity, expect an entry `suggestions.weights.update`.

### U8. Within a minute, on the guest site, /plan/romantic-weekend with Light · 3 min · guest
**Steps:** Within a minute, on the guest site, `/plan/romantic-weekend` with **Light**: still F5a, the garden studio (2 nights GH₵1,760).

**Expected:** It holds no more than it suits, so the change doesn't touch it. Back in System, tap **Back to the defaults** (the boxes change, the list re-ranks) and **Save**.

### U9. Signed in as someone who isn't a sys-admin (any host user),… · 2 min · sysadmin
**Steps:** Signed in as someone who isn't a sys-admin (any host user), `/admin/82brands/system/suggestions` gives "Page not found".

**Expected:** Signed out, it sends you to sign in.

### U10. On a phone, the page fits · 2 min · guest
**Steps:** On a phone, the page fits.

**Expected:** The points first, then Try a trip below them, everything reachable by scrolling.

## V. Timeline dots and Near you (#224, #225, PR #231)

### V1. On a phone, open any planner (for example /plan/romantic-weekend) · 3 min · guest
**Steps:** On a phone, open any planner (for example `/plan/romantic-weekend`).

**Expected:** Every dot on the timeline sits exactly in the middle of the coloured bar: the white stop dots, the dark night dots and the orange "Home" dot. Check the same on a laptop.

### V2. On the canvas · 2 min · guest
**Steps:** On the canvas.

**Expected:** Boards C-Sky, C-Curate, D-Multi-Day and D-Group-Stay show their dots centred on the bar.

### V3. On a laptop, the home page's Near you shows four cards across the… · 3 min · guest
**Steps:** On a laptop, the home page's **Near you** shows four cards across the full width and no grey scrollbar under them.

**Expected:** If there are more than four, a round arrow appears at the right edge of the cards: click it to move along one card, and a back arrow appears on the left. Two dots under the row show where you are.

### V4. On a phone · 2 min · guest
**Steps:** On a phone.

**Expected:** Near you swipes sideways, each card snaps into place, there's no scrollbar, and the dots under the row follow your swipe.

### V5. With the keyboard · 2 min · guest
**Steps:** With the keyboard.

**Expected:** Tab moves through the cards in order, and the arrows (on a laptop) show a focus ring.

## W. A stay's own page, photos and four stays to a row (#226, #227, #228, #232)

After the pull request for #226 to #228 is merged and on staging. Use a laptop (at least 1280 wide) unless a test says phone. "This weekend" is the coming Saturday; the dates below are for Saturday 5 December, so read them for your own weekend. Prices are the test data's from section 0; the extra photos arrive with the seed that runs on deploy (F1 has 5, F2 4, F3 3, F5a 2).

- [ ] W1 Stays door, this weekend's Saturday night alone, 2 people: the stays sit four to a row (9 stays: two full rows and one on the third). Each card is a square photo with the price on it (F2: "GH₵880 · 1 night", a Saturday night, #209), then the name, who runs it, and "1 night, 2 of you". No Make it a trip and no things to do on the cards.
- [ ] W2 Hover over F2's photo: arrows appear; the right arrow moves to photo 2 (the second dot fills) and the page stays on the Stays door.
- [ ] W3 Click F2's name: the address is /stays/senchi-f2?date=2026-12-05&nights=1&guests=2. Photos: one large on the left, two small in the middle, one tall on the right, and **Show all 4 photos**. The box on the right says Book F2, a flat for two; one line, "Sat 5 → Sun 6 Dec, 1 night, 2 guests", with **Change**; GH₵880, "1 weekend night × GH₵880", 1 room × 1 night; **Book this stay**; "Nothing to pay yet. You see the whole stay before anything is booked." Scroll down: the box stays in view.
- [ ] W4 Tap Show all 4 photos: full screen, "1 / 4". Right arrow key: "2 / 4". Esc: it closes and the focus is back on Show all 4 photos.
- [ ] W5 Change to 2 nights: GH₵1,584, "1 weekday night × GH₵704 + 1 weekend night × GH₵880" (Saturday, then Sunday night), and the address says nights=2. Reload: the same.
- [ ] W6 Under Things to do while you're here, each day lists what's open. Tap one: the button reads **Book with 1 thing to do**. Tap it again: back to **Book this stay**.
- [ ] W7 With nothing kept and 2 nights, tap Book this stay: the planner shows F2 alone at GH₵1,584 (no transfer, no extras), and I say "Here's your trip: F2, a flat for two. Shape it however you like." with a capital F.
- [ ] W8 Open /stays/senchi-f3?nights=2&guests=2, keep **Island cruise on the Volta** in the second day's group, tap Book with 1 thing to do: the planner shows F3 and the island cruise, and I say "Here's your trip: F3, a flat for two, plus island cruise on the Volta. Shape it however you like." Reload: both are still there.
- [ ] W9 In that planner, tap F3: the sheet shows a strip of its photos with "1 / 3". Tap the second photo: full screen at "2 / 3". Esc closes the photo only; the sheet stays open.
- [ ] W10 /stays/senchi-f5a?guests=3: "Sleeps up to 2, so it can't take 3 of you." and no Book button. Change who to 2: Book this stay. /stays/senchi-f5b?guests=4: "Best for two, tight for four."
- [ ] W11 Open Cabin for two (Weekend Cabins) for a Friday arrival, 1 night: "At least 2 nights when you arrive on a Friday." with **Make it 2 nights**. Tap it: GH₵1,878, 1 room × 2 nights, Book this stay.
- [ ] W12 /stays/dodi-island-cruise: page not found (only stays live under /stays). /experiences/resort-day-pass-lunch: the photo grid with 4 photos and no booking box.
- [ ] W13 Phone: the Stays door shows one card per row with no arrows; swiping a card's photo moves its dots. /stays/senchi-f1: a strip of photos with "1 / 5"; swipe twice: "3 / 5". The page never scrolls sideways, and the booking box sits under the details.
- [ ] W14 /stays/senchi-f3?nights=99&guests=abc&date=1999-01-01: the box falls back to this weekend, Friday to Sunday, 2 guests, GH₵1,760 (GH₵880 when only Saturday is left).

**Changes to earlier tests.** O's "Make it a trip" and T's Stays door steps now go through the stay's page: tap the stay's name on the Stays door, then the booking button on its page. Everything after that is unchanged.

## X. The guest app: install, update, offline (#33, #96)

After the pull request for #33 is merged and on staging. You need an Android phone with Chrome and, if you have one, an iPhone. Steps for guests and the rollback are in docs/manual/10-guest-app.md.

- [ ] X1 Android, Chrome: open the staging site (tap **Refresh** if it says a new version is ready) and scroll to the footer. **Get the app** sits before Privacy. Tap it: a sheet with the ShowUpGo icon (a white G and location pin with a yellow dot, on green), "ShowUpGo on your home screen", and **Install**. (If Chrome hasn't offered it yet, the sheet says to use the ⋮ menu instead; reload once and wait a few seconds, then try again.)
- [ ] X2 Tap Install, confirm: the icon is on the home screen as **ShowUpGo**. Open it: full screen, no address bar, a lagoon-green status bar. Get the app is gone from the footer.
- [ ] X3 iPhone, Safari: Get the app shows "Three taps on iPhone" with a picture of each (⋯ next to the address bar, Share, Add to Home Screen, then Add; leave Open as Web App on). Follow them: ShowUpGo opens from the home screen full screen.
- [ ] X4 In the installed app, open the home page, an occasion, its planner (change something), and an experience page. Turn on flight mode and close the app. Open it again: those pages open as you left them, and the planner shows your change. A page you never opened shows the phone's own "no internet" page.
- [ ] X5 Still offline, in the planner: the plan shows but the price can't update. Turn flight mode off: the price comes back on the next change.
- [ ] X6 Leave the app open on the planner. Ask me for any small release (or merge any pull request to staging) and wait for Railway to finish. Switch to another app for 15 minutes, then back: a dark card says "A new version is ready. Your plan is saved, so nothing is lost." with Refresh and Later.
- [ ] X7 Tap Later: the card goes and stays gone until the next release. Repeat X6 and tap **Refresh**: the app reloads and the plan is exactly as you left it.
- [ ] X8 The back office (/admin) is never kept for offline: in flight mode in the installed app, opening /admin shows the phone's "no internet" page, never an old copy.

**Rollback.** Only if the app itself breaks: Railway → Variables → NUXT\_PWA\_SELF\_DESTROY = true → redeploy; open the app once with a signal and it becomes the plain website again. I tested this on a test browser (one service worker before, none after); you don't need to test it on staging.

## Y. Saved lists and hearts (#229)

After the pull request for #229 is merged and on staging. Start in a private window so you have no saved lists. Use a laptop unless a test says phone. Prices are the test data's.

- [ ] Y1 Home page, Near you: tap the heart on Island cruise on the Volta. It fills pink with a small pop and a message says "Saved to My saves" with **Change list** and **Undo**. The header's heart turns pink with a 1. The page doesn't move.
- [ ] Y2 Tap **Change list**: "Save to a list", Island cruise on the Volta, with My saves ticked. Type "Team day" and tap Create: Team day appears ticked too. Untick My saves: only Team day is ticked. Tap Done.
- [ ] Y3 Stays door, This weekend: tap the heart on F2's photo. The message says "Saved to Team day" (the list you used last) and you stay on the Stays door.
- [ ] Y4 Home page, Celebrating: tap the heart on Anniversary or birthday: "Saved to Team day".
- [ ] Y5 Open F3's page: a **Save** button with a heart sits above the photos, right. Leave it.
- [ ] Y6 Tap the header's heart: Saved, with chips My saves 0 and Team day 3 (Team day selected). Under it: **Plan a stay with these**, **Share on WhatsApp**, **Rename**, **Delete list**, then Stays (F2, from GH₵704 a night), Things to do (Island cruise, GH₵235 a person) and Occasions (Anniversary or birthday). At the bottom: lists are kept on this phone.
- [ ] Y7 Tap Plan a stay with these: the planner has F2 and the island cruise, and I say "Here's your trip: F2, a flat for two, plus island cruise on the Volta. Shape it however you like."
- [ ] Y8 Back on Saved, put Riverside lunch and the island cruise in My saves (hearts on their pages, then Change list), open My saves and tap **Plan a day with these**: the Lake day out planner with just those two, and "Here's your day: island cruise on the Volta and riverside lunch."
- [ ] Y9 Rename My saves to "team DAY": "You already have a list with that name." and the name stays. Rename it to "Mum's 60th": the chip changes.
- [ ] Y10 In Team day, tap the filled heart on F2: "Removed F2, a flat for two from your saves" with Undo, and Stays disappears. Tap Undo: F2 is back.
- [ ] Y11 Tap Share on WhatsApp: WhatsApp opens with "My list "Team day" on Senchi:" and a link. Open the link on your phone (no saved lists there): "Shared with you", Team day, the same three things with empty hearts. Tap **Keep this list**: a Team day chip appears and all three hearts fill. Reload: still there.
- [ ] Y12 Delete list on Mum's 60th: it asks "Delete Mum's 60th" or "Keep it"; delete: the chip goes. With the Saved page open in a second tab, that tab drops the chip too.
- [ ] Y13 Unpublish Riverside lunch in the back office, then reload Saved: it moves to "No longer available" with **Remove**. Publish it again: it's back with its price.
- [ ] Y14 Phone (360 to 400 wide): the header fits on one line: the name, the heart with a count, and Ask a person (on the narrowest phones, just the WhatsApp icon). Hearts on cards are easy to hit and don't open the card.
- [ ] Y15 Back office → Senchi Retreat → Catalogue: a **Saves (30 days)** column. F2 and the island cruise show at least 1 each from these tests; products nobody saved show 0.
- [ ] Y16 A fresh private window on Saved: the heading Saved with "Everything you've hearted, in lists you name…" under it, then "Nothing saved yet. Tap the heart on anything you like and I'll keep it here." with See stays and See occasions.

## Z. Speed on a phone (#239)

After the pull request for #239 is merged and on staging. Nothing should look different apart from the occasion pages' sign-up form; pages should feel quicker on a phone.

- [ ] Z1 On a laptop, open pagespeed.web.dev, paste the staging home page address and run it. The **Mobile** tab: Performance 90 or more, Accessibility 100, SEO 100. Repeat for an occasion page (Honeymoon) and the Stays door (`/stays`). Staging's numbers can differ from the build test by a few points either way: what fails a pull request is the test on the build, not this.
- [ ] Z2 Honeymoon on your phone: the "Hear when it opens" form has labels above plain boxes. Type 12 in WhatsApp number: the box turns red with "Use 024 123 4567 or +233 24 123 4567" under it. Fix it, tick the first box and tap Tell me when it opens: "Thank you. You're on the list. I'll message you when Honeymoon opens."
- [ ] Z2b Any occasion page on your phone: body text is in your phone's own font (Roboto on Android, San Francisco on iPhone) and the big headings keep the occasion's font (for example Honeymoon's serif heading). The back office still uses Plus Jakarta Sans. On the planner, the boarding pass's date, people and nights sit in outlined boxes instead of lighter tinted ones.
- [ ] Z3 Stays door on your phone: the first row of stays shows at once and the rest a moment later; swiping a card's photo shows its other photos.
- [ ] Z4 Back office: sign in, open your organisation and the menu under your name. There's no Language item any more (English only, D53). An address starting /fr or /es shows Page not found.

## AA. The public API for agents and partners (#118)

All in a laptop browser on staging (Firefox and Chrome show JSON neatly). Replace `<staging>` with the staging address. Nothing here needs signing in; do these in a private window to be sure.

- [ ] AA1 Open `<staging>/llms.txt`. Near the end there's a heading **API** with one link, **Public API (OpenAPI 3.1)**. Open it: JSON starting `"openapi": "3.1.0"`, with 7 paths under `paths` (/themes, /themes/{slug}, /experiences, /experiences/{slug}, /partners, /partners/{slug}, /availability) and `servers` pointing at `<staging>/api/v1`.
- [ ] AA2 Open `<staging>/api/v1/themes`: 11 occasions. With the seed settings, Honeymoon, Wellness reset and Diaspora homecoming are `"status": "coming_soon"` and the other 8 are `"bookable"`; any you've changed in System → Themes follow your setting. Each has a `url` that opens its page.
- [ ] AA3 Open `<staging>/api/v1/themes/lake-day-out`: a `policy` named Day trip with `"depositPercent": 100` and the payment, cancellation, exception and weather sentences from the occasion page; `stops` lists the same stops as the page, and a stop whose product is still a draft shows `"published": false` with no partner or price. Press Ctrl+F and search `netRate`, then `markup`: no matches.
- [ ] AA4 Open `<staging>/api/v1/experiences?kind=stay_night`: the same stays as the Stays door, each with `"currency": "GHS"`, a `guestPricePesewas` (price × 100: 70400 is GH₵704) and `minNights`. Search `draft`, `phone` and `email`: no matches.
- [ ] AA5 Pick a date two weeks ahead and open `<staging>/api/v1/availability?product=senchi-f2&date=<that date>&days=3&guests=2&nights=2`: three days, each `"availability": "open"` (unless you closed F2 that week), start time 14:00, `"unitLabel": "1 room × 2 nights"`. Then open F2's stay page for the same date, 2 nights, 2 guests: its total in cedis equals the first day's `amountPesewas` ÷ 100.
- [ ] AA6 Take a Friday at least a week ahead: `<staging>/api/v1/availability?product=test-weekend-cabin&date=<that Friday>&days=2&guests=2&nights=1`: both the Friday and the Saturday say `"too_short"` with `"minNights": 2`. (Skip if the test cabins were removed.)
- [ ] AA7 Mistakes get a sentence, not a crash: `<staging>/api/v1/experiences?kind=boat` → statusCode 400, "kind is one of experience, meal, day\_pass, stay\_night, transfer or add\_on."; `<staging>/api/v1/availability?product=senchi-f2&date=2020-01-01` → 400, "That date has passed."; `<staging>/api/v1/experiences/no-such-thing` → 404.
- [ ] AA8 Drafts stay hidden even for you: signed in as sys-admin in a normal window, open `<staging>/api/v1/experiences/<slug of a product that's a draft in Catalogue>` → 404 (the guest page with `?preview=1` still shows it to you).
- [ ] AA9 The limit (PowerShell): `1..125 | % { try { (iwr <staging>/api/v1/partners -UseBasicParsing).StatusCode } catch { $_.Exception.Response.StatusCode.value__ } } | group` → about 120 answers of 200 and the rest 429. Straight after, the home page still opens; a minute later the API answers again.

## AB. Lighter guest pages (#243)

Guest pages no longer load the back office's toolkit. Nothing should look different; these check that nothing broke.

- [ ] AB1 Phone, home page: tap the heart on any Near you card. A dark bar at the bottom says "Saved to My saves" with **Change list**, **Undo** and a ×. Tap Undo: the heart empties and the bar goes. Tap the heart again, then the ×: the bar closes and the heart stays filled.
- [ ] AB2 Laptop, same thing: the bar sits bottom right. Hover over it and wait 10 seconds: it stays while the pointer is on it and goes about 5 seconds after you move away. Save again, press Tab until Change list is focused, then Esc: the bar closes.
- [ ] AB3 Saved page: Rename a list to the name of another list you have: "You already have a list with that name." in the same bar, with a yellow left edge.
- [ ] AB4 Phone, Stays door (Experiences or stays → Stays): while it says "Checking what's free…", four grey squares hold the place, then the stay cards replace them. How it works, under the stays, never jumps into view and back.
- [ ] AB5 Lake day-out: the **Plan this day** button is the same teal with white text; each stop's booking chip (Instant, or On request) is a small rounded label, Instant in light teal.
- [ ] AB6 Signed out, tap **Staff sign in** in the footer: the sign-in page opens normally (the page reloads once). Sign in: the back office looks as before, sidebar, cards, tables and colours.
- [ ] AB7 Back office toasts and tooltips still work: in System → Suggestions change a number and Save: "Saved" toast top right as before. Hover a collapsed sidebar icon: its tooltip shows.
- [ ] AB8 From the back office, open the guest site from the browser's address bar, then go back: both pages look right, no unstyled flash that stays.

## AC. Keep or skip: build your own from ideas (#111)

On your phone unless it says laptop. Prices are the seed prices on staging; if you changed a product's price in the back office, expect yours.

- [ ] AC1 Lake day-out page: under **Plan your day** there's **Or build your own from ideas**. Tap it: "Lake day-out", then **Keep what you love**, and a card for **Island cruise on the Volta** (Experience, Dodi World, 5 hours, GH₵235 a person, "Confirmed when you book.", tag "In my lake day-out plan"). Under the card: a cross, Tell me more, a heart, and "1 of 6 ideas". The skip and keep buttons sit above the bar at the bottom without scrolling.
- [ ] AC2 Drag the card slowly to the right: a green **Keep** stamp fades in. Let go past about a quarter of the way: it flies off and **Riverside lunch** is next. "Kept so far" shows Island cruise on the Volta. Drag the next card only a little and let go: it springs back.
- [ ] AC3 Tap **Tell me more** on Riverside lunch: the card turns over to the name, the price and "That's all I have on it for now…" with a **See its page** link; the button now says **Back to the photo**. Tap it: the photo side comes back.
- [ ] AC4 Tap the cross: **Return transfer from Accra** is next, with "Partner to confirm", "Price to confirm" and "Still being set up with the partner…". Tap the heart. The bar says "2 kept, for 2, 1 price to confirm" and "GH₵470 so far". Tap **Undo** (under the buttons): the transfer is back on top and out of Kept so far.
- [ ] AC5 Tap "see them all as a list": Getting there, Experience, Food (Riverside lunch, Celebratory riverside lunch, Riverside dinner) and Day pass, each with Keep or Kept. Tap **Keep** on Riverside lunch: it turns to Kept. Tap "go back to the cards".
- [ ] AC6 Reload the page: Island cruise and Riverside lunch are still kept. The bar says "2 kept, for 2" and **GH₵940**. Tap − next to the 2: 1, and GH₵470. Tap + twice: 3, and GH₵1,410.
- [ ] AC7 Tap **See my day**: the planner opens with "Here's your day: island cruise on the Volta and riverside lunch. Shape it however you like." and the same total as the bar showed.
- [ ] AC8 Romantic weekend → build your own: 7 ideas, Riverside dinner first, and **Two nights with breakfast** among them. Keep the dinner and the two nights, skip the rest: "That's every idea. You kept 2 of 7." with **See my day** and **Look at the 5 I skipped**. Tap the second: the deck starts again at Island cruise. Tap See my day: the planner shows a trip with 2 nights, and since the lodge isn't set up yet I pick F2 for you ("That stay can't sleep all 2 of you then, so I picked F2…").
- [ ] AC9 Laptop: focus the card with Tab and press → to keep and ← to skip. With a screen reader, each choice is read out (on Romantic weekend's first card: "Kept riverside dinner. 6 more to go.").
- [ ] AC10 A coming-soon occasion (`/plan/honeymoon/ideas`): "I can't plan this one yet" with Join the list. A made-up address (`/plan/nothing/ideas`) shows Page not found.

## AD. Take the plan with you: share, calendar, directions (#96)

Start each test from a fresh Lake day-out plan (tap Start over if you shaped it), for 2 on the date the pass shows.

- [ ] AD1 Phone, Lake day-out planner: under the day, **Share this plan** and **Add to my calendar**. Tap Share this plan: the phone's share sheet opens with "My plan for a lake day-out on \<date>: return transfer from Accra, island cruise on the Volta, riverside lunch." and a link. Send it to yourself on WhatsApp. Back in the planner: "Sent. Whoever opens it gets this plan to shape for themselves, with prices fresh from me."
- [ ] AD2 Open that link on another phone (or a private window): the planner says "Here's your day: return transfer from Accra, island cruise on the Volta and riverside lunch. Shape it however you like.", with the same date, 2 people and the same total. The address bar then shows just /plan/lake-day-out.
- [ ] AD3 Laptop, same button: no share sheet, so a dark bar says "Link copied. Paste it in WhatsApp or anywhere." Paste it in a new tab: same as AD2.
- [ ] AD4 Shape the day first (drop the lunch, add another stop), then share: the friend's copy has your stops, not my original plan.
- [ ] AD5 Tap **Add to my calendar**: a file `lake-day-out-<date>.ics` downloads and the bar says "Your day is in a calendar file: open it to add all 5 parts to your calendar. If the plan changes, add it again." Open it: 07:00–07:15 Pick-up: Return transfer from Accra; 07:00–08:40 On the road: About 1 h 40 to Akosombo; 09:00–14:00 Island cruise on the Volta, at Akosombo port; 14:30–15:45 Riverside lunch; 17:00–18:40 Drive back to Accra. Each says the times are my suggestions and links back to the plan.
- [ ] AD6 A trip: Romantic weekend planner, Add to my calendar: the stay shows as one event from check-in on the first day to 11:00 on the day you leave, and things on day 2 are on day 2's date.
- [ ] AD7 In the planner, tap the Island cruise: the sheet shows "Meeting point: Akosombo port." and **Directions**. Tap it: maps opens at Akosombo port, Ghana. The cruise's own page (`/experiences/dodi-island-cruise`) has the same line and link.
- [ ] AD8 Any occasion page: **Share** sits at the top right by "Occasions / \<name>". On the laptop it copies `<staging>/lake-day-out` (without anything you added to the address, such as `?utm_source=`). On the phone it opens the share sheet with the occasion's name and tagline.

## AE. What's paid when (#32, PR #251)

After #251 is on staging. On your phone, open a plan, choose a date and number of guests, and look for the "What happens when you book" box under the total. Romantic weekend uses the Standard policy (30% when you book, the rest 7 days before). Lake day out uses the Day trip policy (all when you book). The exact figures for ten trips are in [Senchi quote worked examples](https://claude.ai/artifact/ModTg18hqwnGciHX6Vy3kv); check those by example number.

### AE1. Deposit and balance · 5 min · guest
**Steps:** Romantic weekend, 2 guests, a date at least 3 weeks away, every stop showing a price (remove any "to confirm" stop).

**Expected:** "GH₵A when you book, and the other GH₵B by Sat 9 Jan." (with your own date). A is 30% of the total, rounded up to the pesewa. A + B is exactly the total shown. The date is 7 days before your trip, written as weekday, day, month. Example run on the code: total GH₵940 on Sat 16 Jan 2027 gives "GH₵282 when you book, and the other GH₵658 by Sat 9 Jan."

### AE2. Day 8 · 2 min · guest
**Steps:** Same plan, date 8 days from today.

**Expected:** The split as in AE1, with the balance due tomorrow.

### AE3. Day 7 or sooner · 2 min · guest
**Steps:** Same plan, date exactly 7 days from today, then 3 days from today.

**Expected:** Both times: "GH₵(total), all when you book." (the balance would be due today or earlier, so it's all paid up front).

### AE4. Day trip · 2 min · guest
**Steps:** Lake day out, 2 guests, any date, every stop priced.

**Expected:** "GH₵(total), all when you book." for any date, even months away.

### AE5. Something to confirm · 2 min · guest
**Steps:** Romantic weekend with a stop that says "to confirm" (a stay or transfer without a price).

**Expected:** No total, and no paid-when line. The "Nothing to pay yet" line still shows.

### AE6. Change the group · 2 min · guest
**Steps:** In AE1, change guests from 2 to 4.

**Expected:** The line updates with the new total within a second; A is still 30% rounded up and A + B is still the total.

### AE7. Reload and share · 2 min · guest
**Steps:** Reload the AE1 plan, then open its shared link in a private window.

**Expected:** The same figures and date both times.

### AE8. Worked examples · 2 min · guest
**Steps:** For each of the 10 examples in the worked-examples doc, build that trip on staging.

**Expected:** Total, when-you-book amount, balance and due date match the doc. Report any mismatch as "AE8 example 4 fail · …".

## AF. No signal (#31, PR #256)

After #256 is on staging. Use your phone. Before you start, with a signal, open the home page, then the Lake day-out planner, then reload the planner once so the app can keep it on the phone. Note the group size and the stops.

### AF1. Change with no signal · 3 min · guest
**Steps:** Turn on airplane mode. Tap + twice by Who.

**Expected:** Who goes up by 2. The bar at the bottom says "Priced when you're back online" with no cedi amount. The note under the date says "You're offline. Your plan is saved on this phone, and I'll price it as soon as you're back online."

### AF2. Reload with no signal · 3 min · guest
**Steps:** Still in airplane mode, pull down to reload (or close the tab and open the planner again).

**Expected:** The planner opens. Who shows the new number from AF1, the stops are the same and in the same order, "Saved on this phone" shows at the top, and the bar says "Priced when you're back online".

### AF3. Signal back · 2 min · guest
**Steps:** Turn airplane mode off and don't tap anything.

**Expected:** Within a few seconds the bar shows a price "for" the new group size from AF1, and the offline note goes away.

### AF4. Never an old price · 2 min · guest
**Steps:** With a signal, wait until the bar shows a price. Turn on airplane mode and tap + once.

**Expected:** The old amount disappears straight away; no amount is shown for the new group until you're back online.

### AF5. A trip with nights · 2 min · guest
**Steps:** Repeat AF1 to AF3 on Romantic weekend, changing nights instead of people.

**Expected:** The same three results, with nights kept after the offline reload.

### AF6. A page never opened · 2 min · guest
**Steps:** In airplane mode, open an occasion you have never opened on this phone.

**Expected:** The phone's own "no internet" page. This is known and tracked in #235; it is not a failure.

## AG. Calendars on the first tap (#257, PR #258)

After #258 is on staging. Try each on your phone and on your laptop. On an iPhone, note if any of them needs a second tap: older iPhones may only put the cursor in the field.

### AG1. Pick dates · 3 min · guest
**Steps:** Open the home page, tap **Stays**, tap the When and who line, then **Pick dates**.

**Expected:** The calendar opens in the same sheet on that tap, on the days chosen, with a price under every free night. The phone's own calendar doesn't open here any more (#827).

### AG2. Choose the nights · 2 min · guest
**Steps:** Tap a day 3 weeks away, then the day two after it, then **Show stays**.

**Expected:** The sheet closes, the line shows those days and "2 nights", and the stay cards update.

### AG3. Change it · 2 min · guest
**Steps:** Tap the line again, then **Pick dates**.

**Expected:** The calendar opens on the nights chosen, marked from the day you arrive to the day you leave.

### AG4. Back to the answers · 2 min · guest
**Steps:** Tap **Quick answers**, then this weekend's first answer, then **Pick dates**.

**Expected:** The answers come back with their prices; the calendar then opens on this weekend.

### AG5. A stay's page · 2 min · guest
**Steps:** Open any stay card. In its booking box, tap the line (on the laptop too).

**Expected:** The sheet opens on the calendar, with that stay's own prices.

### AG6. The planner · 2 min · guest
**Steps:** On the Lake day-out planner, tap **When** on the pass.

**Expected:** The calendar opens on that tap (on a laptop the designed one under the pass's When, and choosing a day changes the date on the pass).

### AG7. The laptop calendar · 5 min · guest
**Steps:** On a laptop (Chrome, Edge or Firefox with a mouse): open the Lake day-out planner and click **When** on the pass. Go forward two months with the **›** button and back with **‹**. Pick a day.

**Expected:** The calendar is in the site's own look: a month with Monday first, today ringed, days before the first bookable day greyed and struck through and not pickable, the chosen day filled. **‹** and **›** change the month. Picking a day closes it and the pass shows that day. The browser's own calendar never shows as well.

### AG8. Closing it · 3 min · guest
**Steps:** On the laptop, open the calendar from the planner's When. Click the field again. Open it again and press Escape. Open it again and click on the page outside it.

**Expected:** Each of the three closes it. After Escape or a click on the field the cursor is back in the field. The date is unchanged by closing.

### AG9. Keyboard · 4 min · guest
**Steps:** On the laptop, click the planner's When so the calendar opens. Use the arrow keys, then Enter on a day. Then Tab to the field and type a date with the number keys.

**Expected:** The arrow keys move between days (Page Up and Page Down by month); Enter picks the day and closes the calendar. Typing a date into the field still works and the pass follows it.

### AG10. Phones keep their own in the planner · 3 min · guest
**Steps:** On a phone (Android Chrome or iPhone): tap the planner's **When**.

**Expected:** The phone's own date picker opens, as before. The Stays door and a stay's page use the sheet's calendar instead (AS).

### AG11. Edges of the range · 3 min · guest
**Steps:** On the laptop open the calendar from the planner's When and go forward month by month as far as it goes.

**Expected:** Days past the last bookable day (18 months ahead) are greyed and can't be picked; no day outside the range can end up in the field.

## AH. Build your own: an empty day with the mood set (#111, PR #303)

After #303 is on staging. On your phone. Which things to do, food and extras appear depends on what is published on staging; where a test names one, use any published one of that kind.

Once #309 is on staging, every address in this section opens the chat start first (section AK), and each address gains `&chat=1`. Tap **Show me my day** at the top right to reach the empty day, then carry on with the test.

### AH1. Celebrating · 5 min · guest
**Steps:** Open `/plan?mood=celebrating`.

**Expected:** The address becomes `/plan/anniversary-or-birthday?own=celebrating`. Top left says "Back home". The pass says "Build your own" and "A celebration", with no tagline under it. Under the pass, a dashed panel says "Your day is empty. Let's fill it." and has three ways in: Keep or skip ideas, Add by kind (chips: Getting there, Things to do, Food, Stays, Extras) and Tell me. Under the panel, "Or start from one of my plans" lists Anniversary or birthday and Graduation. The bar at the bottom says "GH₵0 nothing planned yet". There is no "Make it a night?" box and no "Tap a stop to swap" line.

### AH2. Every mood · 4 min · guest
**Steps:** Open each address and check where it lands.

**Expected:** The pass title and the plans offered under the panel.

- `/plan?mood=escaping` → `/plan/lake-day-out?own=escaping`, "A getaway": Lake day-out, Romantic weekend, A stay at Senchi.
- `/plan?mood=work` → `/plan/team-day-out?own=work`, "A team day": Team day-out, Business trip.
- `/plan?mood=events` → `/plan/funeral-weekend?own=events`, "A family gathering": Funeral weekend.
- `/plan` → `/plan/lake-day-out?own=day`, "Your own day": Lake day-out, Romantic weekend, Team day-out, Anniversary or birthday.
- `/plan?mood=party` → the same as `/plan`.

### AH3. Add by kind · 5 min · guest
**Steps:** On the celebrating day, tap Things to do.

**Expected:** A sheet that says "Add to your day" above "Things to do". It lists the published experiences and day passes, each with its partner, price and length, and an Add button. Tap Add on Island cruise on the Volta. Expected: the sheet closes and the cruise appears on the sky at a time. The reply says "Added island cruise on the Volta to your day." The panel is gone. The bar shows a price for 2, and the pass now has "Clear my day" and "Add from ideas".

### AH4. A kind with nothing published · 3 min · guest
**Steps:** If any kind's chip has nothing published on staging, tap it.

**Expected:** "Nothing of this kind is open for booking yet. Tell me what you'd like in the talk box and I'll pass it to your host when you book." If every kind has something, mark this test not applicable.

### AH5. Tell me · 4 min · guest
**Steps:** Open `/plan?mood=celebrating` with an empty day (tap Clear my day if needed). Tap Tell me.

**Expected:** The cursor goes into the box at the bottom, whose placeholder says "A boat cruise, then lunch". Type `a boat cruise, then lunch` and press Enter. Expected: if both are published, the reply is "Added island cruise on the Volta and riverside lunch." Both appear on the sky, and the bar prices them.

### AH6. Saying no adds nothing · 2 min · guest
**Steps:** On an empty own day, type `no lunch` and press Enter.

**Expected:** Nothing is added, and the reply is "Tell me what you'd like in the day, like "a boat cruise, then lunch", or add by kind."

### AH7. Adding by words on my plans · 2 min · guest
**Steps:** Open `/plan/lake-day-out` and type `add a cake`.

**Expected:** If the celebration cake is published, the reply is "Added celebration cake." and the cake joins the stop before it.

### AH8. Clear and undo · 2 min · guest
**Steps:** On an own day with stops, tap Clear my day.

**Expected:** The reply is "Cleared. Your day is empty again." and the panel is back. Tap Undo. Expected: the stops come back as they were.

### AH9. Keep or skip from an own day · 3 min · guest
**Steps:** On an empty celebrating day, tap Keep or skip ideas.

**Expected:** `/plan/anniversary-or-birthday/ideas?own=celebrating` opens. Above "Keep what you love" it says "A celebration", and there is no "Or start from my plan" link. Keep two ideas and tap See my day. Expected: the planner shows "A celebration" with just those two stops, and the address ends in `?own=celebrating`.

### AH10. Kept apart · 2 min · guest
**Steps:** After AH9, open `/plan/anniversary-or-birthday` (no own).

**Expected:** The occasion's own plan, as you left it. Then open `/plan?mood=celebrating` again. Expected: your own day with the two stops from AH9, and "Saved on this phone" at the top.

### AH11. Reload · 2 min · guest
**Steps:** On your own day, reload the page.

**Expected:** The same stops, date and group, and the pass still says "A celebration".

## AI. Make it yours on the home page (#111, PR #304)

After #303 and #304 are on staging. On your phone, then a laptop.

### AI1. The last card in a row · 4 min · guest
**Steps:** On the home page under "Or pick an occasion", tap Celebrating and swipe the row to its end.

**Expected:** After Honeymoon there is a white card with a dashed edge and a pink plus in a circle. It says "Make it yours" and, under it, "Start from an empty day and I'll build the day with you." It is the same height as the postcards.

### AI2. It opens an empty day · 2 min · guest
**Steps:** Tap Make it yours.

**Expected:** The planner opens with "Build your own" and "A celebration", and the address ends in `/plan/anniversary-or-birthday?own=celebrating` (section AH).

### AI3. Every row · 3 min · guest
**Steps:** Go back, then do the same on Work and teams, Events and Escaping.

**Expected:** Each row ends with Make it yours. The plus is orange-red on Work and teams, dark on Events and teal on Escaping. Each opens its own day: A team day, A family gathering and A getaway.

### AI4. Counts unchanged · 2 min · guest
**Steps:** Carry on from AI3.

**Expected:** The numbers on the tabs still count occasions only: Work and teams 2, Events 2, Escaping 4, Celebrating 3.

### AI5. Laptop · 2 min · guest
**Steps:** On a laptop, tap Celebrating.

**Expected:** Four cards across, Make it yours last, with the dashed edge turning dark when you point at it.

## AJ. Tell me builds your own (#111, #305, PR #306)

After #303, #304 and #306 are on staging. Use the Tell me box on the home page: type each phrase and press Enter. The answer slides up over the page (#827, section AS): one list, each way on a row.

### AJ1. Nothing fits · 4 min · guest
**Steps:** Type `Something different for my mum's retirement`.

**Expected:** "I don't have a ready plan for that, so let's build one. Which is it closer to?" Under it: **A celebration** and **A getaway**, each "Build it with me", then **Ask a person**, "On WhatsApp".

### AJ2. The two cards · 2 min · guest
**Steps:** Tap A celebration.

**Expected:** The empty day "A celebration" (section AH1). Go back, ask again and tap A getaway. Expected: the empty day "A getaway" on Lake day-out.

### AJ3. Ask a person · 2 min · guest
**Steps:** After AJ1, tap **Ask a person**.

**Expected:** WhatsApp opens a chat with the support number, with a message that names the page you were on.

### AJ4. A birthday on a boat (#305) · 2 min · guest
**Steps:** Type `A boat day for my brother's 40th`.

**Expected:** "Sounds like a celebration. Pick one and I'll plan it.", then Anniversary or birthday, Lake day-out, **Make it yours** and **Ask a person**. Make it yours opens "A celebration".

### AJ5. Still a boat trip · 2 min · guest
**Steps:** Type `a boat trip`.

**Expected:** Lake day-out comes first, and the reply is "Sounds like a proper break. Pick one and I'll plan it."

### AJ6. A team · 2 min · guest
**Steps:** Type `a day out for my team of 25 colleagues`.

**Expected:** "Sounds like a work trip. Pick one and I'll plan it.", Team day-out, Lake day-out, then Make it yours, which opens "A team day".

### AJ7. On an occasion page · 2 min · guest
**Steps:** On Lake day-out's page, open Tell me in your own words and type `Something different for my mum's retirement`.

**Expected:** The same answer as AJ1, over that page.

### AJ8. Laptop · 2 min · guest
**Steps:** On a laptop, repeat AJ4.

**Expected:** The sheet sits in the middle of the window, about as wide as a phone, with the same list.

## AK. The chat start (#111, PR #309)

After #303, #304, #306 and #309 are on staging. On your phone. Before you start, clear the site's data in your browser settings, or use a private tab, so no plan is saved on the phone. Prices depend on what is published on staging.

### AK1. An own day starts as a chat · 4 min · guest
**Steps:** On the home page, tap Celebrating and then Make it yours at the end of the row.

**Expected:** The address ends `?own=celebrating&chat=1`. The pass says "Build your own" and "A celebration", and a strip under it says "Nothing yet: your answers fill it". Top right says "Show me my day". Then a short pause and "Lovely. What are we celebrating?", with tiles appearing one after another: A birthday, An anniversary, A graduation, Something else. The box at the bottom says "Or say it in your own words".

### AK2. What for · 2 min · guest
**Steps:** Tap A birthday.

**Expected:** "A birthday" appears as your reply on the right. The pass changes to "A celebration" above "A birthday". Then "Which day?" with This Saturday, Next Saturday (each with its date) and Pick a date.

### AK3. Which day · 2 min · guest
**Steps:** Tap Next Saturday.

**Expected:** Your reply reads "Next Saturday, \<its date>", the pass's When shows that date, and "How many of you?" follows with Just me, Two of us, 3 to 5, 6 to 10.

### AK4. Exactly how many · 3 min · guest
**Steps:** Tap 6 to 10.

**Expected:** "Exactly how many?" with − 6 + and That's us. Tap + once, then That's us. Expected: "7 of us", the pass's Who shows 7, and "What should the day have?" follows. Its tiles are Surprise me, then one each of Something to do, Food and A special touch (where published), then That's it.

### AK5. Add one · 2 min · guest
**Steps:** Tap Something to do.

**Expected:** Your reply names the experience. I answer "Done: \<it>." and "Anything else?". The strip under the pass shows it at its time, and the bar prices it for 7.

### AK6. The pass stays in view · 2 min · guest
**Steps:** Scroll the conversation.

**Expected:** The pass and its strip stay at the top under the site header, and each new line comes into view above the bar at the bottom. On a short screen the pass slides up under the header to make room, and its last stops stay in view.

### AK7. That's it · 3 min · guest
**Steps:** Tap That's it.

**Expected:** The chat closes. "Here's your day. Shape it however you like: tap a stop, drag it, or tell me." The sky shows your stops, the address ends `?own=celebrating`, and the pass still says "A birthday".

### AK8. Comes back as you left it · 2 min · guest
**Steps:** Reload, then go home and tap Make it yours on Celebrating again.

**Expected:** No chat either time; your day on the sky, still "A birthday" with 7 people.

### AK9. Your own words · 3 min · guest
**Steps:** In a private tab, type `Something different for my mum's retirement` in Tell me on the home page and tap A getaway.

**Expected:** The chat shows "Lovely. What's the getaway for?", then your words as your reply, then "Which day?". The pass's title is your words, cut short with "…" if long.

### AK10. Typed answers · 3 min · guest
**Steps:** Continuing AK9, type `next sunday, 4 of us` and send.

**Expected:** When and Who change on the pass, "How many" is not asked, and "What should the day have?" comes next. Then type `a boat cruise and lunch`. Expected: "Done: \<the cruise> and \<the lunch>." and both show on the strip. Say it with the mic instead of typing: the same.

### AK11. Something else · 3 min · guest
**Steps:** On a fresh own day (private tab, `/plan?mood=work`), tap Something else.

**Expected:** "Tell me in a few words, below.", with the cursor in the box. Type `Q1 kickoff` and send. Expected: the pass's title becomes "Q1 kickoff" under "A team day", and "Which day?" follows. The group tiles start at 10 of us (a team day takes 10 to 40).

### AK12. Pick a date · 2 min · guest
**Steps:** At "Which day?", tap Pick a date.

**Expected:** The calendar opens. Choose a date. Expected: the date appears as your reply and on the pass, and the next question follows.

### AK13. Words that don't fit · 3 min · guest
**Steps:** At "Which day?", type `soon`.

**Expected:** "Which day? Try "Saturday", "next Sunday" or "13 March", or tap one." At "What should the day have?", type `a helicopter`. Expected: "I can't book that yet. Tap one of these, or That's it to see your day."

### AK14. From an occasion page · 4 min · guest
**Steps:** In a private tab, open Lake day-out and tap Plan your day.

**Expected:** The address ends `?chat=1`, and the first line is "Let's plan your lake day-out. Which day?" (there is no "what for"). The strip shows the occasion's own stops. Answer the day and Two of us. Expected: "Anything to add?" with things not already in the day. Tap That's it. Expected: the sky with the occasion's stops for 2.

### AK15. No group question when there's no choice · 2 min · guest
**Steps:** In a private tab, open Romantic weekend and tap Plan your trip. Tap a day.

**Expected:** Straight to "Anything to add?"; it never asks how many.

### AK16. Show me my day · 2 min · guest
**Steps:** Mid-chat on any of these, tap Show me my day.

**Expected:** The chat closes with what's answered so far kept on the pass.

### AK17. Saved plans skip it · 2 min · guest
**Steps:** After AK14, tap Plan your day on Lake day-out again.

**Expected:** No chat; your saved day opens on the sky.

### AK18. Reduced motion · 2 min · guest
**Steps:** With reduce motion on (iPhone: Settings, Accessibility, Motion), repeat AK1.

**Expected:** No typing pause and no sliding tiles; everything just appears.

### AK19. A business trip starts midweek · 3 min · guest
**Steps:** In a private tab, open Business trip and tap Plan your trip. Look at the day tiles, then tap Show me my day.

**Expected:** The tiles read "This Tuesday" and "Next Tuesday" with a Tuesday's date from tomorrow on (never "Saturday"), and the pass shows a Tuesday.

### AK20. A romantic weekend starts on a Friday · 3 min · guest
**Steps:** In a private tab, open Romantic weekend and tap Plan your trip. Look at the day tiles. Then open Lake day-out the same way.

**Expected:** Romantic weekend offers "This Friday" and "Next Friday". Lake day-out still offers "This Saturday" and "Next Saturday".

### AK21. Nothing hides under the bar · 5 min · guest
**Steps:** On a phone, in a private tab, open `/plan/lake-day-out?chat=1`. Tap **This Saturday**, then **Two of us**. Type `add the kotoka pick-up` and send, then type `continuing my testing` and send. Then tap **That's it** and scroll to the end of the day.

**Expected:** After every step the newest bubble shows whole, under the blue pass and above the bar at the bottom, with the first tiles under it. That holds when the bar grows to ask "Add each flight's number and time to book." At the end of the day, "Nothing to pay yet. The price you see has no booking fee on top." sits above the bar.

## AL. Who a stay suits, set in the back office (#208)

A stay's page now has **Who it suits**: the occasions, feel, price band, booked-together key and Best for that the planner's stay suggestions read. Sign in as the host's owner or admin on a laptop (AL5 and AL6: a sys-admin). Every expected result came from running the code on the seeded test stays. Use the test lodge **Riverside room with breakfast** unless a test names another product. Put the room back as each test says, so other sections keep their results.

### AL1. What the riverside room suits · 3 min · backoffice
**Steps:** Catalogue → Products → **Riverside room with breakfast**. Find **Who it suits**.

**Expected:** Occasions picked: Romantic weekend, Anniversary or birthday, A stay at Senchi. Feel picked: Quiet and Romantic. Price band **Middle**. Booked together as empty. Best for empty, with "Fewer than it sleeps (2); empty = all" under it. Nothing under "Keys your other stays use" (the flats belong to another supplier). Honeymoon, Wellness reset and Diaspora homecoming carry an "interest" badge.

### AL2. Only stays have it · 1 min · backoffice
**Steps:** Open **Island cruise on the Volta**.

**Expected:** No **Who it suits** card.

### AL3. A key with a space is refused · 2 min · backoffice
**Steps:** On the riverside room, type `riverside rooms` in Booked together as and press **Save**.

**Expected:** A red message: "The booked-together key is 1 to 40 lower-case letters, digits and dashes, like senchi-retreat". Reload: Booked together as is still empty.

### AL4. Capitals are lowered · 2 min · backoffice
**Steps:** Type `Riverside-Rooms` and press **Save**, then reload. Then empty the box and save again.

**Expected:** "Saved", and after the reload the key reads `riverside-rooms`. Emptied and saved, it reloads empty.

### AL5. A price band changes the pick · 6 min · sysadmin
**Steps:** System → Suggestions. Try Romantic weekend, 1 night, 2 people, Spend **Light**, Feel **Quiet**. Then on the riverside room set Price band to **Light**, **Save**, and try the same trip again.

**Expected:** Before (a Saturday night): 1. F5a, the garden studio +7, GH₵880; 2. F2, a flat for two +4, GH₵880; 3. F3, a flat for two +4. After: 1. Riverside room with breakfast +8, GH₵763 (badges "Made for the occasion +3", "The feel asked for +3", "The spend asked for +3", "Confirms on request −1"); 2. F5a +7; 3. F2 +4. Put the room's band back to **Middle** and save.

### AL6. Taking an occasion off · 4 min · sysadmin
**Steps:** System → Suggestions, the default trip (A stay at Senchi, 1 night, 2 people). Then on the riverside room untick **A stay at Senchi**, **Save**, and try the trip again.

**Expected:** Before: the room is sixth, +2 (U2). After: F2, F3, F4, F5a, F5b and F5 come first, and the room is lower, at −1, with no "Made for the occasion". Tick A stay at Senchi again and save; it's sixth again.

### AL7. Emptied on purpose stays empty · 4 min · backoffice
**Steps:** On the riverside room, untick every occasion and feel, set Price band to **Let the price decide**, and **Save**. Reload. After the next deploy of the test site (ask Josh when it has run), reload again.

**Expected:** After each reload everything stays empty, with the line "With no occasion, the planner can still suggest it for size and spend, but never as made for the trip." The seed doesn't put the old choices back. Then set it back as AL1 shows and save.

### AL8. Best for · 3 min · backoffice
**Steps:** On the riverside room (sleeps 2), set Best for to **1**, **Save** and reload. Then try **3**. Then clear it and save.

**Expected:** 1 saves and reloads as 1. The box won't go above 2. Cleared, it saves and reloads empty.

### AL9. A new stay gets the card once saved · 3 min · backoffice
**Steps:** Open **Simple decorated set-up** (a draft add-on). Change Kind to **Night's stay** and look for Who it suits. Press **Save**, then look again. Change Kind back to **Add-on** and save.

**Expected:** No card before saving. After saving as a night's stay, **Who it suits** shows with nothing picked, Price band **Let the price decide**, nothing under "Keys your other stays use", and Best for locked with "Set Max guests first". Changed back to Add-on and saved, the card goes.

### AL10. A partner's room can't join the host's flats · 2 min · backoffice
**Steps:** On the riverside room, look at "Keys your other stays use".

**Expected:** Nothing listed: `senchi-retreat` belongs to Senchi Retreat's own flats, a different supplier. Typing it anyway and saving is accepted, but the planner never puts the room together with the flats.

### AL11. Senchi's own flat, still at an estimated rate, can be edited · 4 min · backoffice
**Steps:**
1. Catalogue → Products → **F2, a flat for two**. **This rate is an estimate** is on. Add " Garden view." to the end of its description and press **Save**. Reload.
2. Set the markup to 20, say why the price changes, and press **Save**. Reload.
3. Untick **Partner's terms are on file** and press **Save**. Reload, then take " Garden view." out again and save.

**Expected:** 1: "Saved"; after the reload the words are there and it still says **Published**. 2: "Not ready to publish", with "The rate is still marked as an estimate"; the markup reloads as 15. 3: "Not ready to publish", with "The partner's terms are not on file"; the box reloads ticked. Taking the words out saves.

## AM. System → Planner: the day's rules as settings (#661, D275)

Worked out with `layoutDay()` on the seeded Lake day-out (pick-up, Dodi's island cruise of 5 hours, the riverside lunch with no length of its own). Saving needs two-step sign-in. Put every setting back at the end (AM9): every other section expects the defaults.

### AM1. The page and its defaults · 3 min · sysadmin
**Steps:** In the platform organisation, open **System → Planner**.

**Expected:** six cards, the last **The app on the home screen** (guest booking N7): **The planner's day** (nineteen settings, starting **Accra to Senchi by road, each way** 90 minutes, 30 minutes to 240 minutes, and **A transfer from Accra picks up at** 07:00), **Travel estimates** (130%, 70 km/h, 10 minutes, 25 km, 5 km, 15 km, 120 minutes), **Airport pick-ups and drop-offs** (45 minutes, 180 minutes, 4, 60 minutes, 8, 40), **Ideas** (10 cards) and **Treasure trails** (seven settings, starting 25 metres). Times are lists in quarter hours. Each card says "Nothing changed".

### AM2. The pick-up follows its setting, the drive the map · 5 min · guest
**Steps:**
1. As a sys-admin set **Accra to Senchi by road** to 120 and **A transfer from Accra picks up at** to 06:30 (reason "AM2").
2. Within a minute, open `/plan/lake-day-out` in a private window.

**Expected:** the day reads: pick-up **06:30**, "About 1 h 40 to Akosombo", the island cruise **08:30** to 13:30, the riverside lunch **14:00** to 15:15, free time, "Drive back to Accra" at **17:00**, **Home in Accra 18:40**. The 120 changes nothing by itself: the cruise has a place, so its drive is the travel estimate, as on `/near/accra` (D470). It is used only when nothing in the day has a place: "About 2 h on the Akosombo road".

### AM3. Lunch follows its hours · 4 min · guest
**Steps:**
1. Set **Lunch is served from** to 14:00 (reason "AM3").
2. Open `/plan/lake-day-out` again, tap the riverside lunch and **Change time**.

**Expected:** the times offered run from **14:00** to 15:30 (with the default, from 12:00). With AM2's pick-up the cruise ends at 13:30, so the lunch is at 14:00, with no red. Pick 14:30: it moves there.

### AM4. The deck's size · 3 min · guest
**Steps:**
1. Set **Cards in the keep-or-skip deck** to 5 (reason "AM4").
2. Open `/plan/lake-day-out/ideas`.

**Expected:** the deck has at most **5** cards (the list view counts them).

### AM5. An occasion's first day · 3 min · guest
**Steps:**
1. In **System → Themes**, Edit **Business trip**, open **Status**, set **Plans start on** to Thursday, then **Review and publish**.
2. Open `/plan/business-trip` in a private window (no plan saved on the phone).

**Expected:** the boarding pass's date is a **Thursday**, three to nine days from today; the "Which day?" tiles say "This Thursday" and "Next Thursday". Then set **Plans start on** back to Tuesday and publish; the change is in the theme's own versions, not in System → Planner's History.

### AM6. Arrivals and bags a pick-up takes · 6 min · guest
**Steps:**
1. Set **Arrivals one pick-up takes** to 2 and **Big bags one arrival can bring** to 5 (reason "AM6").
2. Plan Diaspora homecoming with its airport pick-up for 4 (the airport pick-ups section's set-up), add a second arrival, then try a third; on one arrival press **+** on big bags past 5.

**Expected:** the third arrival is refused: "That's 2 flights, the most one pick-up takes. Use Ask a person at the top for more."; big bags stop at **5**.

### AM7. Travel estimates on the near-you page · 4 min · guest
**Steps:**
1. Open `/near/accra` and note the time to Dodi's island cruise.
2. Set **Average speed on the way** to 30 km/h (reason "AM7") and reload after a minute.

**Expected:** the times are longer (about twice the driving part, plus the same 10 minutes to get going), and the "Under 1 hour" to "Worth a night" groups move with them.

### AM8. A booking keeps the day it was made with · 10 min · guest
**Steps:**
1. Put back what AM2 to AM7 changed (as AM9). With the defaults, book a Lake day-out for 2 and pay (booking-payment test plan), and open its trip card from the booking page (**Share the day**).
2. As a sys-admin set **A transfer from Accra picks up at** to 06:00 (reason "AM8").
3. Reload the trip card, and open a new Lake day-out plan.

**Expected:** the booked trip's card still says pick-up 07:00 and home 18:40; the new plan's pick-up is 06:00.

### AM9. Put them back · 2 min · sysadmin
**Steps:** Set every System → Planner setting changed in AM2 to AM8 back to its default, with the reason "Back to defaults".

**Expected:** each card says "Nothing changed" at the defaults, and History lists every change with its reason.

## AN. Weekday, weekend and peak rates for a stay (#209, D313)

F2 and F3 carry the brief's rates: GH₵704 a night, GH₵880 on Friday and Saturday nights, GH₵1,115 on peak dates (Easter, 26 to 28 March 2027; Christmas and New Year, 15 December 2027 to 5 January 2028; Easter, 14 to 16 April 2028). A night is the day it starts on: Friday night is Friday into Saturday. Unless a test says otherwise, use a Thursday at least three weeks ahead whose weekend isn't a peak date, 2 guests. Saving a new rate asks **Why does the price change?** and needs two-step sign-in (#710): turn it on first, and type any few words.

### AN1. The stay's page lists what a night costs · 3 min · guest
**Steps:** Open `/stays/senchi-f2`.

**Expected:** Price says **from GH₵704 a night**. **What a night costs** lists **GH₵704** other nights, **GH₵880** Friday and Saturday nights, and **GH₵1,115** on peak dates, naming the ones still to come with their first and last night. Under Questions, "How much is it?" starts "From GH₵704 a night. Friday and Saturday nights are GH₵880."

### AN2. Thursday to Sunday, night by night · 3 min · guest
**Steps:** On `/stays/senchi-f2` choose the Thursday, 3 nights, 2 people.

**Expected:** **GH₵2,464**, "1 weekday night × GH₵704 + 2 weekend nights × GH₵880", "1 room × 3 nights".

### AN3. One rate says it once · 3 min · guest
**Steps:** The same box: the Monday before, 2 nights; then the Friday, 2 nights.

**Expected:** Monday: **GH₵1,408** and no line of nights. Friday: **GH₵1,760**, "2 weekend nights × GH₵880".

### AN4. Easter: peak wins over the weekend · 3 min · guest
**Steps:** Arriving Thursday 25 March 2027, 5 nights.

**Expected:** **GH₵4,753**: "2 weekday nights × GH₵704 + 3 peak nights × GH₵1,115" (Thursday and Monday are weekday nights; Friday, Saturday and Sunday are peak).

### AN5. The Stays door and the planner agree · 4 min · guest
**Steps:** On the Stays door choose the Thursday, 3 nights, 2 people and read F2's price. Open F2 and tap **Book this stay**.

**Expected:** GH₵2,464 on the card, and GH₵2,464 for F2 in the planner with the same line of nights under it. A stay with one price (F1, the big flat) shows no line of nights.

### AN6. Cards say "from" · 3 min · guest
**Steps:** Save F2 and F1 with their hearts, and open **Saved**.

**Expected:** F2 says "from GH₵704 a night"; F1, which has one price, says "GH₵1,877 a night".

### AN7. Set a stay's rates · 5 min · backoffice
**Steps:** Catalogue → F3 → **Weekend and peak nights**. Set **Weekend rate** to 800 and read the line under the boxes. Tap **Thu** under Weekend nights. **Save**. Open `/stays/senchi-f3` and choose the Thursday, 1 night.

**Expected:** Before saving, "Guests pay GH₵704 a weekday night, GH₵939 a weekend night and GH₵1,115 a peak night." After, the page says "Thursday, Friday and Saturday nights" at GH₵939 and the Thursday night costs GH₵939.

### AN8. Rates that don't fit are refused · 4 min · backoffice
**Steps:** On F3: Weekend rate **500**; then back to 800 and Peak rate **700**; then Peak rate 950 and remove every peak date. Try **Save** each time.

**Expected:** The line in red, and the same words when you save: "The weekend price is below the weekday price. Put the lower rate as the weekday rate and choose which nights cost more."; "The peak price is below the weekday or weekend price."; "Add the dates the peak rate is for." Nothing is saved: reload shows the last saved rates.

### AN9. Peak dates · 4 min · backoffice
**Steps:** Reload F3. Add **Independence weekend**, first night a Friday in the future, last night the Sunday. Then add another run that starts on that Sunday.

**Expected:** The first joins the list in date order. The second is refused: its name "overlaps the peak dates before it."

### AN10. Fewest nights at peak · 4 min · backoffice
**Steps:** On F3 set **Fewest nights at peak** to 2, **Save**, and ask for one night on 26 March 2027 on its page.

**Expected:** "At least 2 nights for Easter." with **Make it 2 nights**; one tap prices two peak nights at GH₵2,230.

### AN11. Take the rates off, and put them back · 4 min · backoffice
**Steps:** On F3 empty **Weekend rate** and **Peak rate**, **Save**, and ask for a Friday and Saturday. Then set 750 and 950, weekend nights Fri and Sat, the three runs of peak dates above, Fewest nights at peak empty, and **Save**.

**Expected:** Without rates: GH₵1,408, no line of nights, and the page says "GH₵704 a night" with no list. After putting them back, AN2 on F3 gives GH₵2,464.

### AN12. A booking keeps its price · 8 min · sysadmin
**Steps:** Book F3 for the Thursday, 3 nights, and don't pay yet. Set F3's Weekend rate to 800 and **Save**. Reload the booking's page and open it in the back office. Put 750 back.

**Expected:** Still **GH₵2,464**, with "1 weekday night × GH₵704 + 2 weekend nights × GH₵880" under Pay on the guest's page and under the stop in the back office. A new quote for the same nights said GH₵2,582 while the rate was 800.

### AN13. A company's agreed price is for any night · 6 min · sysadmin
**Steps:** On a test company's rate card (companies and invoices test plan) price F3 at GH₵650, with a reason (two-step sign-in on), and open the company's booking link for the Thursday, 3 nights, F3.

**Expected:** GH₵1,950: 3 × GH₵650, no weekend or peak price and no line of nights.

## AO. A suite and its rooms (#274, D314)

F5, the garden suite, is sold whole or as two studios, F5a and F5b, which are the same rooms. Booking the suite takes both studios for those nights; booking a studio takes the suite; the studios don't take each other. Use Tuesdays at least three weeks ahead that nobody has booked (call them T1, T2, T3), 2 guests, 1 night. Until booking opens to guests, "book" means System → Payments, card 6 (booking and payment test plan, section A): A stay at Senchi, the date, guests, nights, and the stay's name in the address (`senchi-f5`, `senchi-f5a`, `senchi-f5b`).

### AO1. All three on a free night · 2 min · guest
**Steps:** Stays door, T1, 1 night, 2 people.

**Expected:** F5, the garden suite GH₵1,232, F5a, the garden studio GH₵704 and F5b, the deck studio GH₵704, each with Make it a trip.

### AO2. A studio takes the suite · 5 min · sysadmin
**Steps:** Book `senchi-f5a` for T1. Search T1 again on the Stays door.

**Expected:** F5 and F5a are full; F5b is still GH₵704 with Make it a trip.

### AO3. The planner says so too · 3 min · guest
**Steps:** Open `/plan/stay-at-senchi?stay=senchi-f5&date=<T1>&guests=2&nights=1`.

**Expected:** "F5, the garden suite is taken that night, so I picked F2, a flat for two: sleeps 2, the lowest price that fits, made for this kind of trip." Tap F2: **Other places that sleep all of you** has F5b, the deck studio, and neither F5 nor F5a.

### AO4. The other studio can still go · 3 min · sysadmin
**Steps:** Book `senchi-f5b` for T1.

**Expected:** Booked at GH₵704.00. On the Stays door all three are now full.

### AO5. The suite takes both studios · 4 min · sysadmin
**Steps:** Book `senchi-f5` for T2, 4 guests. Search T2 on the Stays door for 2 people.

**Expected:** Booked at GH₵1232.00. F5, F5a and F5b are all full; F2, F3 and F4 are not.

### AO6. A booking that wasn't paid gives the night back · 20 min · sysadmin
**Steps:** Leave AO5 unpaid until its hold runs out (15 minutes, or what System → Bookings says), then search T2 again.

**Expected:** All three are open again.

### AO7. Never the suite with its own studio · 3 min · sysadmin
**Steps:** Book T3 with stops `senchi-f5,senchi-f5a`, 6 guests.

**Expected:** Red notice "Not booked: Part of your day can't be booked on that date."

### AO8. Both studios in one booking · 3 min · sysadmin
**Steps:** Book T3 with stops `senchi-f5a,senchi-f5b`, 2 guests.

**Expected:** Booked, two lines at GH₵704.00, total 1408.00.

### AO9. Closing a studio leaves the suite on sale · 5 min · sysadmin
**Steps:** Catalogue → F5a, the garden studio → Schedule: close a free Tuesday. Search that day on the Stays door. Then remove the closed date.

**Expected:** F5a is closed that day; F5 and F5b are open. After removing it, all three are open.

### AO10. Setting it up · 4 min · sysadmin
**Steps:** Catalogue → F5, the garden suite, then F5a, then F2, a flat for two: look at **Part of another stay** on each.

**Expected:** F5 lists F5a, the garden studio and F5b, the deck studio, with no choice to make. F5a says "It is part of" F5, the garden suite. F2 says "Nothing: it is a stay of its own", and its list offers F1, F3, F4 and F5, not F5a or F5b.

### AO11. A quote takes its nights once it's paid · 10 min · sysadmin
**Steps:** Book Team day-out for a free Tuesday, 4 guests, 1 night, stop `senchi-f5`. In Bookings, quote it at GH₵1,232, valid for five days. Search that Tuesday on the Stays door; pay the quote with the test card; search again.

**Expected:** Requested. Before paying, all three are open; after paying, all three are full.

### AO12. The old test units are gone · 2 min · guest
**Steps:** Look for F4, the garden flat and Compact studio on the Stays door.

**Expected:** Neither is there. A booking made on one earlier still opens and reads as before.

## AP. A departure that sells out (#734, D332)

The plan and the product's page say a departure is sold out before anyone tries to book it, from the same places Book checks. "Sold out" means nobody can have a place; "Full" means there are places, but not enough for the people in this plan. S is a Saturday at least four weeks ahead that nobody has booked. Until booking opens to guests, booking needs a sys-admin; the other tests are for anyone.

### AP1. Two departures a day · 6 min · sysadmin
**Steps:**
1. Catalogue → **Guided gorge walk** → Schedule: every day, start times 10:00 and 14:00, 4 places each. Save.
2. In the planner open `/plan/lake-day-out?with=test-gorge-walk&date=<S>&guests=4`, book it at 10:00 and pay with the test card.

**Expected:** Booked at GH₵940.

### AP2. One departure gone · 3 min · guest
**Steps:** Open `/plan/lake-day-out?with=test-gorge-walk&date=<S>&guests=2`.

**Expected:** The walk is at **14:00**, not 10:00, and its card says "Sold out at 10:00." GH₵470, and Book is offered (or "Tell me when booking opens").

### AP3. The time can't be picked · 2 min · guest
**Steps:** Tap the walk, and look under **Start at**.

**Expected:** "The times Test guide: Gorge Walks runs": 10:00 is grey with "sold out" under it and does nothing when tapped. 14:00 is chosen.

### AP4. Not enough places for everyone · 5 min · sysadmin
**Steps:**
1. Book 3 people at 14:00 on S (don't pay yet), then open AP2's link again.
2. Change **Who** to 1.

**Expected:** 1: "Full on Saturday \<S>. I can't book it that day." with **Change the day** and **Remove it**; no Book. 2: the walk is back at 14:00 for GH₵235, still with "Sold out at 10:00."

### AP5. An unpaid hold gives the places back · 17 min · sysadmin
**Steps:** Leave AP4's booking unpaid until its hold runs out (15 minutes, or what System → Bookings says). Open AP2's link again.

**Expected:** The same as AP2.

### AP6. The whole day gone · 5 min · sysadmin
**Steps:** Book 4 people at 14:00 on S and pay. Open AP2's link again.

**Expected:** "Sold out on Saturday \<S>. I can't book it that day.", "Sold out that day" beside the price, no Book, and "Some stops are closed or full on Saturday \<S>. Try another day." **Change the day** to the Sunday after clears all three.

### AP7. The product's page · 3 min · guest
**Steps:** Open `/experiences/test-gorge-walk` and find **When it runs**.

**Expected:** "Every day at 10:00 and 14:00", then "Sold out: Sat \<S>." No line saying the partner confirms the day and time when you ask. A date with only one departure gone reads "Sun \<date> at 10:00".

### AP8. The last places go while you're booking · 6 min · sysadmin
**Steps:**
1. On the Sunday after S, open the planner for 2 people and press Book. Fill in the sheet but don't send it.
2. In another browser, book 4 people at 10:00 and 4 at 14:00 that day.
3. Send the first sheet, then close it.

**Expected:** "Part of your day just filled up or closed on that date. Change it on your day and try again." No booking is made. With the sheet closed, the plan says "Sold out on Sunday \<date>. I can't book it that day."

### AP9. Put the walk back · 3 min · sysadmin
**Steps:** Cancel the bookings made here with a full refund, then set the schedule back to Saturday and Sunday, 07:30, 12 places.

**Expected:** `/experiences/test-gorge-walk` says Saturday and Sunday at 07:30, with no sold-out dates.

## AQ. Flights landing close together share cars (#737, D333)

People on one trip who land on different flights can share cars when that takes fewer of them. The first to land waits for the last. The product is **Kotoka arrivals to Senchi** (GH₵1,408 a car, up to 4 people and 4 big bags); D is any day at least four weeks ahead. Flights: KL 589 at 16:20 and BA 81 at 16:45.

### AQ1. The offer · 5 min · guest
**Steps:**
1. Open `/plan/lake-day-out?with=test-kotoka-pickup&date=<D>&guests=5`.
2. On the first arrival set KL 589, 16:20, 2 people, 2 big bags. Tap **+ Someone else lands at another time** and set BA 81, 16:45, 2 people, 1 big bag.

**Expected:** Each arrival costs GH₵1,408. Under them: "Share cars and book one car fewer? These flights land close together.", "16:20 and 16:45: the 16:20 flight waits about 25 minutes for the last one." and **Share the cars**.

### AQ2. Sharing · 3 min · guest
**Steps:** Tap **Share the cars**.

**Expected:** The first card: GH₵1,408, "shared with the flights landing by 16:45; leaves once the 16:45 flight is in, about 25 minutes later". The second: "No car of its own to pay for · Rides with the 16:20 flight; leaves once everyone is in". The total drops from GH₵2,816 to **GH₵1,408**. The day has one drive, after the 16:45 flight, and ends at 19:15.

### AQ3. Kept on a reload · 2 min · guest
**Steps:** Reload the page.

**Expected:** Both flights are there, still sharing, at GH₵1,408.

### AQ4. A flight that moves too far · 3 min · guest
**Steps:** Change BA 81 to 17:30, then back to 16:45.

**Expected:** At 17:30, 70 minutes after the first: "Nobody shares a car yet. No flights land within 60 minutes of each other in a way that saves a car, so each has its own.", and the total is GH₵2,816. Back at 16:45 they share again.

### AQ5. Own cars after all · 2 min · guest
**Steps:** Tap **Give each flight its own car**.

**Expected:** GH₵1,408 on each card, GH₵2,816 in all, and the offer from AQ1 is back.

### AQ6. No offer when it saves nothing · 3 min · guest
**Steps:** Open AQ1's link with `guests=8`, and set 4 people and 4 big bags on each of the two flights.

**Expected:** GH₵1,408 each and no offer: it would be two cars either way.

### AQ7. Booked, and what the driver's side sees · 8 min · sysadmin
**Steps:** Share as in AQ2 and book it. Open the booking page, then the booking in the back office.

**Expected:** GH₵1,408 to pay. Both pages list "Flight KL 589, lands 16:20 · 2 people, 2 big bags · shares cars with the flights landing 16:20 to 16:45", and the same for BA 81. The back office shows "1 car for 2 flights, 16:20 to 16:45" at GH₵1,408.00 and "2 people in the 16:20 flight's cars" at GH₵0.00.

### AQ8. How close is close · 8 min · sysadmin
**Steps:**
1. System → Planner → Airport pick-ups and drop-offs: set **Flights that can share cars land within** to 20 (reason "AQ8"). Within a minute, do AQ1 in a private window; then change BA 81 to 16:40.
2. Set it to 0 and reload.
3. Put it back to 60.

**Expected:** 1: no offer at 16:45; at 16:40 the offer says "waits about 20 minutes for the last one". 2: no offer. AQ7's booking still shares: it keeps the 60 minutes it was made with.

## AR. A shared link opens as the plan it names (#808, D346)

### AR1. An airport pick-up for three · 3 min · guest
**Steps:** Open `/plan/lake-day-out?with=test-kotoka-pickup&guests=3` in a private tab, and watch the page as it opens. Then reload it.

**Expected:** The airport pick-up is there from the first moment: the lake day's cruise and lunch never show, and the page doesn't jump. Who is 3, the bar says "Here's your day: kotoka arrivals to Senchi. Shape it however you like.", and the address ends `/plan/lake-day-out`. The reload keeps the pick-up and the 3 people.

### AR2. A link to something that isn't there · 2 min · guest
**Steps:** In a private tab, open `/plan/lake-day-out?with=no-such-thing`.

**Expected:** The lake day-out opens as laid out, with its own stops, and nothing says a stop is missing.

### AR3. A plan from a link, changed with no signal · 5 min · guest
**Steps:** On a phone, in an ordinary window (a private one may keep nothing):
1. Open `/plan/lake-day-out?with=test-kotoka-pickup&guests=3`, wait ten seconds, and reload the page once.
2. Turn on flight mode.
3. In the talk box type `4 people` and send it.
4. Tap **+ Someone else lands at another time**.
5. Reload the page.
6. Turn flight mode off and wait a few seconds.

**Expected:** With flight mode on, the bar says "Priced when you're back online", with no price, and a second arrival opens under the first. After the reload both arrivals and the 4 people are still there. With the signal back the price for 4 comes without a tap (#1081).

## AS. The slide-up sheet: Tell me, and when and who (#827, D351 to D354)

One sheet, two uses. Prices are the seeds' and the test lodges', worked out by running the code: a weekday night for two starts from GH₵704, a Friday, Saturday or peak night from GH₵763 (Riverside room with breakfast); F2 is GH₵704, GH₵880 at weekends and GH₵1,115 at Easter. If someone has booked the cheapest stay on a night, "from" goes up.

### AS1. Tell me, on a phone · 3 min · guest
**Steps:** On a phone, home page, type `a boat day for eight` in Tell me and send it.

**Expected:** A sheet slides up over the page, which stays behind it, dimmed. At the top, "You told me" and your words in a box; then "Sounds like a proper break. Pick one and I'll plan it."; then a list you scroll down, never sideways, starting with **Lake day-out**. The keyboard doesn't come up by itself.

### AS2. An occasion opens its planner · 3 min · guest
**Steps:** From AS1, tap **Lake day-out**.

**Expected:** The planner for the lake day-out, not its page. Your words show first, eight people are set, and I ask only "Which day?".

### AS3. An occasion that is coming soon · 2 min · guest
**Steps:** Tell me `honeymoon`, then tap **Honeymoon**.

**Expected:** Its row says "Coming soon. Ask to be told when it opens", and it opens the Honeymoon page with the box to be told.

### AS4. Make it yours, with your words · 2 min · guest
**Steps:** Tell me `a boat day for eight`, then tap **Make it yours**.

**Expected:** An empty day, "A getaway", with your words first and eight people set.

### AS5. Change your words in the sheet · 2 min · guest
**Steps:** From AS1, change the words in the sheet to `my team retreat` and send. Then clear the box and send.

**Expected:** The reply and the list change in place ("Sounds like a work trip…", Team day-out first). Sending an empty box changes nothing.

### AS6. Close it every way · 4 min · guest
**Steps:** Open the sheet from Tell me and close it each way: **Close**; pull the handle down; tap the page behind; on a laptop, Escape; on Android, the Back button. Also pull the handle down a little and let go.

**Expected:** Each closes it and the page is where you left it, with your words still in the box. A little pull springs back.

### AS7. Back from the planner · 2 min · guest
**Steps:** From AS2, use the browser's Back.

**Expected:** The home page, with no sheet stuck over it and the page scrolls.

### AS8. On an occasion's page and the lost page · 3 min · guest
**Steps:** On `/lake-day-out`, open **Tell me in your own words** and type `dinner for our anniversary`. Do the same on `/no-such-page`.

**Expected:** The same sheet over each. On Lake day-out's page the list leaves out Lake day-out.

### AS9. Say it · 3 min · guest
**Steps:** In Tell me tap the mic, allow it, and say "a birthday by the river". In the sheet tap its mic and say something else.

**Expected:** The sheet answers the words it heard, and answers again after the second. With the mic refused, typing still works.

### AS10. When and who opens over the page · 3 min · guest
**Steps:** Phone, Stays door. Tap the box under "Where to, and when?". Tap another answer, then **Close**.

**Expected:** "Where and when?", a box to say it, the towns under **Where**, this weekend, next weekend and a midweek escape, **Pick dates**, Who's coming, and at the bottom the nights chosen and **Show stays**. After Close, the page still shows what it did before.

### AS11. The quick answers · 4 min · guest
**Steps:** Read the answers for two people. Tap next weekend's first answer, then **Show stays**.

**Expected:** Each weekend offers "Fri to Sun" at **from GH₵1,526** and "Sat to Sun" at **from GH₵763**; the midweek escape "Tue to Thu" at **from GH₵1,408**. The bottom line changes with each tap. The page then shows next weekend's days, the address has them, and Riverside room with breakfast is GH₵1,526.

### AS12. When today is in a weekend · 3 min · guest
**Steps:** On a Saturday, open the sheet.

**Expected:** This weekend is that night alone, "Sat to Sun"; next weekend is the Friday after. On a Friday both nights are offered, from today.

### AS13. Cheapest weekend · 6 min · backoffice
**Steps:** On the Stays door's sheet look for **Cheapest weekend**. Then, in Catalogue → F3 → **Weekend and peak nights**, add peak dates "Test peak" from next weekend's Friday to its Saturday, and save. Open `/stays/senchi-f3`, tap the line, **Quick answers**, then **Cheapest weekend**. Take "Test peak" off again.

**Expected:** On the door every weekend costs the same, so the button isn't there. On F3, next weekend says GH₵2,230 and this weekend GH₵1,760 (GH₵880 with one night left). The button is there; tapping it picks the soonest whole weekend at GH₵1,760 and says "Fri … to Sun … is the lowest price of the next 6 weekends."

### AS14. Reload, Back and a shared link · 3 min · guest
**Steps:** After AS11, reload. Then open a stay, and go Back. Then open the address in a private tab.

**Expected:** The same nights and people each time.

### AS15. Pick dates · 4 min · guest
**Steps:** Type `25 march 2027` and send, then **Pick dates**. Read the prices. Tap Fri 26, then Sun 28, then **Show stays**.

**Expected:** The calendar opens on March 2027. Wed 24 and Thu 25 say 704; Fri 26 and Sat 27 say 763; a line says "GH₵ a night, for the cheapest stay free". After the first tap, "Fri 26, leaving…" and "Tap the day you leave"; after the second, "Fri 26 → Sun 28 Mar" and "2 nights · 2 guests · from GH₵1,526".

### AS16. A stay's page starts on the calendar · 4 min · guest
**Steps:** Open `/stays/senchi-f2?date=2027-03-25&nights=1&guests=2` and tap the line in its booking box. Tap Thu 25, then Tue 30.

**Expected:** "Your nights at F2, a flat for two", with the calendar open. Fri 26, Sat 27 and Sun 28 say 1,115 in red with "Easter in red" below. The bottom says "5 nights · 2 guests · GH₵4,753" and the button is **Use these nights**; the booking box then says GH₵4,753 too.

### AS17. A night that is taken · 6 min · guest
**Steps:** Book F2 for one night (a hold is enough). In a private tab open F2's page and its calendar. Tap that night. Then tap the day before it, and the taken night. Then tap the day before it, and the day after it.

**Expected:** The night is struck through and says "taken". Tapping it to arrive: "… is taken. The nearest free nights are … and …." and nothing changes. The day before, then the taken night, is one night: you leave that day. Across it: "… is taken. Leave by then, or arrive after it."

### AS18. The fewest nights · 3 min · guest
**Steps:** On Cabin for two's page (`/stays/test-weekend-cabin`), open the calendar, tap a Friday, then the Saturday after it. Then tap the Sunday.

**Expected:** "At least 2 nights when you arrive on a Friday." after the first tap, and again after the Saturday, which isn't taken as leaving. The Sunday gives 2 nights at GH₵1,878.

### AS19. More than two weeks · 2 min · guest
**Steps:** In the calendar tap a day, then one 15 nights later.

**Expected:** "I book up to 14 nights at a time." and the day you arrive stays chosen.

### AS20. Children and a cot · 4 min · guest
**Steps:** On the Stays door's sheet tap **Children, or a cot?**, add 1 child, switch **A cot** on, **Show stays**.

**Expected:** "They count towards the beds" under Children. The bottom says "2 adults, 1 child and a cot"; the stays shown sleep three, and F2 says "Sleeps up to 2, so it can't take 3 of you."

### AS21. The cot reaches the host · 8 min · backoffice
**Steps:** From AS20 open F1, tap **Book this stay**, look at the plan, then book it with a test payment. Open the booking in the back office.

**Expected:** The plan has "Travelling with 1 child" and "A cot, please" as things for the host, each of which can be taken off. The booking's History has a note, "From the guest's plan: Travelling with 1 child; A cot, please" The guest's own booking page doesn't show it.

### AS22. Too many for one stay · 3 min · guest
**Steps:** On F2's page open the sheet and add a third person. Then on the Stays door ask for 10 people.

**Expected:** On F2: "too small for all of you", and **Use these nights** is grey and does nothing. On the door, the lowest price for ten is several rooms of one stay, and the line under it says so: "Sleeps 10 · 5 rooms". Nobody can add an eleventh.

### AS23. Say when and who · 4 min · guest
**Steps:** In the sheet type each and send: `two nights from friday for four of us`; `next weekend, 2 adults and a baby`; `midweek`; `26 to 28 march`; `a weekend in march`; `no cot`; `10 adults and 3 kids`; `hello`.

**Expected:** "Got it: …" with the days, the nights and the people each time: 2 nights and 4 guests; next weekend, 2 adults and a cot; Tuesday to Thursday; Fri 26 to Sun 28 March; the first whole weekend of March; no cot. `10 adults and 3 kids`: "I can take up to 10 of you here…" and nothing changes. `hello`: "I didn't catch a place, a day or how many of you. Try "Akosombo, from Friday for four of us"."

### AS24. The keyboard alone · 5 min · guest
**Steps:** On a laptop, Tab to the line and press Enter. Tab through the sheet. In the calendar use the arrow keys and Enter. Press Escape.

**Expected:** Focus stays in the sheet and shows a ring. In the calendar one Tab reaches the days and the arrows move by day and by week. Escape closes the sheet and focus is back on the line.

### AS25. Prices that don't come · 3 min · guest
**Steps:** Open the Stays door, turn the phone's data off, then open the sheet and tap **Pick dates**. Turn data on and tap **Try again**.

**Expected:** The answers say "Price not in yet" and the calendar "I couldn't check the prices just now."; the days can still be read. Trying again brings the prices. (If the sheet had never been opened before the signal went, it may not open; the page still works.)

### AS26. What a weekend is · 6 min · sysadmin
**Steps:**
1. System → Bookings: set **The nights a weekend is** to Thursday to Saturday, with a reason. Reload the Stays door and open the sheet; open F2's page and its sheet's **Quick answers**.
2. Set **The nights a midweek escape is** to Wednesday and Thursday, and save.
3. Put both back.

**Expected:** 1: the door offers "Thu to Sun" and "Sat to Sun"; F2's page keeps "Fri to Sun", its own weekend nights. 2: refused, "A midweek escape can't be on a weekend night." 3: Friday and Saturday again.

### AS27. Less motion · 2 min · guest
**Steps:** Turn on **Less motion** at the foot of the page (or the phone's reduce motion) and open both sheets.

**Expected:** They appear and go without sliding.

### AS28. A day already started · 4 min · guest
**Steps:** On the Lake day-out planner swap a stop, so the pass says "Your version of". Go home, tell me `a boat day for eight`, and tap **Lake day-out**.

**Expected:** Your own day opens, not a new one, now for 8, and it says "You told me "a boat day for eight". This is the day you already started, now for … and 8 of you. Shape it, or tap Start over for a fresh one." If you had only looked at that planner and changed nothing, the chat starts as in AS2.

### AS29. The ticket stands alone · 2 min · guest
**Steps:** From AS2, look at the top of the planner. Then the same from **Make it yours**.

**Expected:** The coloured ticket has all four round corners and both notches, with a gap under it. The day so far is in its own box below: an outline and no fill, one stop to a line. On an empty day it says "Nothing yet: your answers fill it".

### AS30. A stay at Senchi, and its old links · 3 min · guest
**Steps:** Open `/stay-by-the-volta`, then `/plan/stay-by-the-volta?stay=senchi-f2&guests=2`. Open `/stay-at-senchi` and tap **Plan your trip**. If you had a plan saved for A stay by the Volta before the change, open `/plan/stay-at-senchi`.

**Expected:** The first two become `/stay-at-senchi` and `/plan/stay-at-senchi`, the second with F2 in the plan for two. The page is called **A stay at Senchi**, and nothing on it says by the lake or by the Volta. A plan saved before is still there.

### AS31. A page left open past midnight · 5 min · guest
**Steps:** Just before midnight (Ghana time), open the Stays door, tap the line and choose tonight for two nights. In another tab open the Lake day-out planner and set the day to today. Leave both open until after midnight, then look at them again.

**Expected:** The Stays door's line starts on the new day, still 2 nights, and under it: "Fri 1 can't be booked any more, so your nights now start on Sat 2." (with your days). The planner's day is the new day, and it says "Friday 1 January can't be booked any more, so your day is now on Saturday 2 January." Neither calendar offers the day that has gone.

## AT. Stays for adults only, and cots (#866, D375)

Expected results come from `scripts/flow-check.mjs` on the seeded test stays. On the test site, set F2 and F3 to **Adults only** first (AT1); leave them so afterwards, they are for couples.

### AT1. Say who may stay · 4 min · backoffice
**Steps:** Catalogue → Products → **F2, a flat for two** → **Who it suits**. Set **Who may stay** to **Adults only** and save. Reload. Do the same for F3.

**Expected:** With **Adults only** the **Cots** box is greyed out: "None: it takes adults only". After the reload it still says Adults only, and the occasions, feel and the rest are as they were.

### AT2. A child coming, on the Stays door · 4 min · guest
**Steps:** Open the Stays door, tap the line, **Children, or a cot?**, one adult and one child, and **Show stays**. Then the same line with two adults.

**Expected:** With the child, F2 and F3 aren't in the list, and above it: "I've left out 2 stays: they're for adults only." With two adults they are back and the line is gone. The prices in the sheet follow: with a child, none is F2's.

### AT3. F2's own page, with a child · 3 min · guest
**Steps:** Open F2's page (**Guests** says "1 to 2, adults only"). Tap the line in the booking box and choose one adult and one child.

**Expected:** The sheet says "for adults only". Tap **Use these nights**: "F2, a flat for two is for adults only, so it can't take your child." with **See stays that take children**, which opens the Stays door with the same nights and people. There is no **Book this stay**. The same with two adults and only **A cot**: "it can't take a baby".

### AT4. A cot · 5 min · guest
**Steps:** With a cot asked for, open **Hilltop chalet for four**, **Family room for three** and **F1, the big flat** on nights they are open.

**Expected:** The chalet: "There's no cot here, so bring your own." The family room: "It has a cot. I'll ask your host to put it in your room." F1 says nothing about it, as nobody has said; the wish still goes with the booking.

### AT5. The planner finds another stay · 4 min · guest
**Steps:** Open `/plan/stay-at-senchi?stay=senchi-f2&guests=2&children=1` with a date a month away. Then take **Travelling with 1 child** off **Your wishes for your host**.

**Expected:** "F2, a flat for two is for adults only, so I picked …", another stay, and tapping it offers neither F2 nor F3. With the wish gone they are offered again.

### AT6. Children said to the planner · 4 min · guest
**Steps:**
1. Open `/plan/stay-at-senchi?stay=senchi-f2&guests=2` with a date a month away. In the talk box type "2 adults and 2 children".
2. On the home page, in **Tell me**, type "a boat day for 2 adults and 3 kids" and tap **Lake day-out**, on a phone with no lake day-out started.
3. In a new private window do the same with "a boat day on 13 March". When asked "How many of you?", type "three kids", then "5 of us".

**Expected:** 1: 4 people, "Travelling with 2 children" in your wishes, and "F2, a flat for two is for adults only, so I picked …", another stay. 2: the planner says "Got it: 2 adults, 3 children.", shows 5 people and asks which day, never how many. 3: after "three kids", "Got it: 2 adults, 3 children." and "And how many of you in all?"; after "5 of us" it shows 5 and goes on to the next question.

## AU. Rooms put together when no one stay fits (#867, D376)

Worked out by running the test site's stays. It needs a group nothing sleeps alone: on the test site take **Riverside room with breakfast**, **Family room for three**, **Cabin for two**, **Hilltop chalet for four**, **F1, the big flat** and **F5, the garden suite** off sale first (Catalogue → the stay → Unpublish), and publish them again after AU3.

### AU1. The price for five · 4 min · sysadmin
**Steps:** On the Stays door tap **Change** and ask for five people, Tuesday to Thursday, about six weeks away. Look at the words above **Show stays**, then at the calendar.

**Expected:** "2 nights · 5 guests · from GH₵2,816", and under it "Sleeps 6 · F2, a flat for two + F5b, the deck studio" (another flat for two in F2's place if F2 is sold). Those nights have a price in the calendar, and the line under it says "or rooms together".

### AU2. Show stays, and plan it · 4 min · sysadmin
**Steps:** Tap **Show stays**, then **Plan a stay in these**.

**Expected:** Above the cards: "No one stay is free for all 5 of you, but these are together", the two flats' names, "GH₵2,816 for 2 nights. They sleep 6." The planner opens with both in the plan, "for 1" on F2 and "for 4" on F5b, at GH₵2,816.

### AU3. One of them sold · 5 min · sysadmin
**Steps:** Book F5b alone on the first of those nights and pay (test card), then ask for five on the same nights again.

**Expected:** Three flats for two instead, GH₵4,224, "Sleeps 6". Never "Nothing big enough". Cancel the booking and publish the stays again.

## AV. Choose the vehicle for a ride (#1083, D419)

It uses the test site's four vehicles for **Ride back to Accra**. They are normally sold only in the flats, so put them on the site first: as the host's owner, **In-stay ordering**, set **Car**, **Big car**, **Minibus** and **Bus back to Accra** to **On the menu and the site**. After AV5 set them back to **Only on the menu**. Pick a date about a month away for every test.

### AV1. One ride, four vehicles · 5 min · guest
**Steps:** Open `/plan/lake-day-out?own=day`, tap **Getting there** and look at the list. Add **Car back to Accra**.

**Expected:** The list has the ride once, "Car back to Accra", GH₵1,200 a car, with no big car, minibus or bus of its own. Added, **Choose how you travel** lists "Car, takes 4 GH₵1,200", "Big car, takes 6 GH₵1,600", "Minibus, takes 14 GH₵2,800" and "Bus, takes 30 GH₵5,500". The car is picked, and the total is GH₵1,200.

### AV2. More people · 4 min · guest
**Steps:** From AV1, tap plus until **Who** says 7.

**Expected:** "2 cars, take 4 each GH₵2,400" is picked, with "2 big cars, take 6 each GH₵3,200", the minibus at GH₵2,800 and the bus at GH₵5,500 beside it. The total says GH₵2,400 for 7.

### AV3. Your own choice stays · 5 min · guest
**Steps:** From AV2, tap **2 big cars**, reload the page, then tap plus until **Who** says 10.

**Expected:** The total becomes GH₵3,200. After the reload the big cars are still picked, not the cars. With 10, "3 cars, take 4 each" says "Not enough free that day" and can't be tapped; the two big cars are still picked at GH₵3,200 for 10.

### AV4. A bus with other seats · 5 min · backoffice
**Steps:** In Catalogue open **Bus back to Accra**, set **Max guests** to 22 and save. Reload the plan from AV3. Then set it back to 30.

**Expected:** The plan says "Bus, takes 22 GH₵5,500".

### AV5. Say which · 3 min · guest
**Steps:** On a new `/plan/lake-day-out?own=day` (tap **Start over** if it kept your plan), type "add the minibus back to Accra" in the talk box and send.

**Expected:** The plan has the minibus picked at GH₵2,800, not the car, with the other vehicles beside it. Send "make it a bus": the bus is picked at GH₵5,500, and the ride is still there once.
