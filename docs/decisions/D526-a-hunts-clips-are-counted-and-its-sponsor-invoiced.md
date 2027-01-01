## 2027-01-01 — D526: A clip shared in a hunt adds one to a number, and nothing else leaves the phone

- **Decision (#1337; Josh said yes to the three screens on the canvas, "Hunts by the ticket", third row, 1 January 2027):**
  - **A hunt has the trail's clip** (#129): up to 20 seconds, no sound, made on the phone, with the hunt's title, the team, the day and the site's name in its frame. The way in shows once the team has a flag, and at the end. Its length is the trail's setting (System → Planner). **Add to our album** isn't there yet. The phone isn't asked where it is in a hunt (D386), so the trail's cover while walking can't work here: the screen says to look around first.
  - **Shared, it is counted.** When the phone says that a clip was shared, it tells the server so, once for each clip. The server adds one to a number on the hunt. The request has no body, writes no event, and neither the hunt's version nor the row's own time changes, and the access log has no line for it, so nothing says when. Saving a clip isn't counted, and a tap with no signal is lost rather than kept to send later.
  - **The phone shows its key,** so that only people in the hunt add to the count; it isn't written down with it. 20 an hour for each of them.
  - **The sponsor gets the number** with the rest of its counts, and only where those are given (D518). People share after the hunt too, so this number is read when the report is, and not kept in it. A hunt from before this says "not counted", never 0.
  - **The privacy notice says all of this,** with a new version.
- **Why:** a sponsor asks how far its hunt travelled. A number answers that; who shared, when, or the clip itself would be the guests' (D518).
- **Replaces:** D307's "goes nowhere until the guest sends it" still holds for the clip; what is new is the one number. In D518, "the site doesn't know yet when a clip is shared".
