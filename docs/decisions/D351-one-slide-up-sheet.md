## 2026-12-25 — D351: One slide-up sheet for guest pages; Tell me answers in it and hands over to the planner at the first tile

- **Decision (Josh, 25 Dec 2026, #827; canvas "One slide-up sheet, two uses", Tell me A):**
  - **One component, `SlideSheet`.** It slides up over the page the guest is on: a handle to pull down, Close, Escape or a phone's Back, or a tap on the page behind; the page is as it was. It is the browser's own `<dialog>`, so focus stays inside and goes back to what opened it. No library. Its code loads with the first tap. New guest sheets use it; the older ones (save to a list, near you, booking) move when they are next changed.
  - **Tell me** answers in the sheet everywhere it appears (home, an occasion's page, the 404): the guest's words in their box, to change or say again, my reply, and every way on in one list, none hidden sideways.
  - **The sheet hands over at the first tile.** It never asks what for, which day or how many: those are the planner's. A bookable occasion's tile opens **the planner** on that occasion with the words (it used to open the occasion's page); a day or a number in the words answers that question there. An occasion that is coming soon can't be planned, so its tile opens its page.
- **Why:** in a mic test Josh couldn't tell where the answer was: it appeared under the box, in the middle of the page. A list was chosen over leading with one answer because the first comes from matching words and is often not the best.
- **Replaces:** in #183, "it answers where it is"; #111's row of postcards in Tell me's answer.
