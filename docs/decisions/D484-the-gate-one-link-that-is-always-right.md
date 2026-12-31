## 2026-12-31 — D484: The gate is one link that is always right, and a guest's own is private

- **Decision (#1307, design D "road and photo"):** a **gate** is a pin, one photo with a ring on the gate, the place near it that everybody knows (before, across from or after it, or down a lane), the side of the road, and one line. One page shows it, with no sign-in and no map: the words, the last stretch of road running up to the photo, both ways round, and **Directions**.
- **Who pins it.** The partner, standing there: one photo takes the pin with it. A scout, for the pack: the landmark, then the gate. The host, by hand or by asking the partner for it (D485). A guest, for their own pick-up.
- **Whose gate.** A business has one; a product that meets somewhere else has its own, which comes first. A host never changes a partner's own: saving on a product makes one for that product alone. A scout's becomes the partner's when their product is made, if they have none; for a partner who sells other things already it is that product's only.
- **It goes live as it is pinned.** Nobody approves a partner's gate: it is where they are. The host sees who pinned it and when, and can give a product one of its own.
- **The addresses:** `/at/<business>` and `/at/<business>/<product>`. Messages and pages always give the product's, so a gate of its own given later shows on links already sent. Not `/g/`, the canvas's example: that is shared plans (D160). `/gate/<token>` is a guest's own, `/pin/<token>` the link to pin one, `/pickup/<code>` where a guest pins theirs.
- **Public only while something of theirs is on sale.** Never sold, it is the same 404 as a business that isn't there, so an atlas entry never has one (D455). Taken off sale, the link says they take no guests now and shows no pin, words or photo; somebody who has booked still sees it on their booking.
- **A gate that moves** changes every link already sent. For 30 days the page says the day it moved.
- **It says only what somebody stood there and said.** Metres only with both pins, 20 m to 2 km apart, and when the phones were sure to half of it; "just after" without. Coming the other way there is no landmark yet to count from, so no metres. "Checked at the gate" only for a phone's own pin, sure to within 30 m. A pin on our own list of towns is a town, not a gate.
- **The two defaults Josh picked.** The road's two ends come from our own towns (Accra, and a big town the other way) and whoever pins it can change them. When we don't know where someone starts, the page opens the way the partner told it.
- **Directions, everywhere, go to the pin.** `mapsLink()` searched Google Maps for the meeting point's words, and could open somebody else's gate. Now a place with a pin opens at the pin, in the phone's own maps app. A seeded pin that is only a town's point still goes by the words.
- **A guest's own gate is a home.** It is on no page and in no list. Only the owners and admins of whoever drives them can open its link, from two hours before its day, and each time is written down. It stops 6 hours after the day ends, is deleted that night, and goes when the guest is forgotten or takes it off.
- **Photos** go through the files layer: drawn again at 480, 750 and 1,600 px, so nothing hidden in them is kept.
- **What isn't fixed is a setting** (D267): System → Planner, **Gates**.
- **Why:** nobody in Ghana finds a gate by its address. They find it by the filling station, and by a photo to show somebody at the roadside.
- **Builds on:** D27, D69, D160, D205, D267, D402, D444, D455, D456, D470, D474.
- **Later:** the public API and MCP still give the meeting point's words alone.
- **Migration:** `gate` and `gate_ask`, with row-level security; `gate` on `field_pack`, `is_gate` on `field_photo`.
