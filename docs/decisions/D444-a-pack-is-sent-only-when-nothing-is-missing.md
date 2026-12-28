## 2026-12-28 — D444: A pack is sent only when nothing is missing

- **Decision (#1103):**
  - **A pack** is what we need before one thing a prospect offers can be sold: what a guest would buy and how it is booked, what they charge, what is included, the days and places, the notice, where guests meet them, photos with who took them, and photos of the licence and the insurance. One pack for a prospect for now.
  - **What it can be is what the catalogue sells today:** a product's six kinds and three booking modes, held to the catalogue by a unit test. "Something else" is kept and can't be sent.
  - **Water or a tour** is asked, and is "on the water" already for a prospect found on the water. Either one needs photos of the licence and the insurance; other partners may add them (Josh, 27 Dec 2026).
  - **It is sent only when nothing is missing.** The scout's meter and the server's check are the same list. A sent pack can't be changed until the scout takes it back. One whose partner said no can't be sent.
  - **It never asks how to pay them.** There is no answer for it, here or in the API. A partner gives its payout details itself, once it has joined.
  - **Photos:** the phone makes each one smaller first (2,048 pixels on its longer side), so it goes on a weak signal, and the server draws it again and keeps that copy in the private store, under the organisation (D164, D296). Where it was taken is left out. Only its scout and sys-admins can open it. The picture as the camera took it stays on the phone it was taken with.
  - Sys-admins read packs and photos in System → Scouts. Checking one with a call and a visit, and making a product of it, is #1106.
- **Settings (D267), in System → Scouts:** whether each part is needed (all are), when the papers are (water and tours), the fewest photos (3), the most (6), and the most of each paper (2).
- **Personal data:** a photographer's name and what a licence says are read by the scout and sys-admins, and are never in an event or a log. They go with the prospect: by default 12 months after the last visit or change, 6 after a no (#1139, D442).
- **Why:** half a pack means a second trip, or a listing with a guess in it.
