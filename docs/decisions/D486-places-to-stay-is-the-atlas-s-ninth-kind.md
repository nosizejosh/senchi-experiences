## 2026-12-31 — D486: Places to stay is the atlas's ninth kind

- **Decision (#1318):** `stay`, **Places to stay**, joins the eight kinds, so a hotel, guest house or resort a scout makes a prospect from **Places to check** (D482) has a kind that fits.
  - **In the data:** one migration adds it. A kind somebody added by hand under that key or name is left as it is (D424: add, never rename).
  - **On a scout's phone:** it has the bed drawing (one added by hand under another key keeps the plain pin), and is chosen already when they start from a place to stay. They can choose another. Sights and markets still choose nothing: they could be several kinds.
  - **For guests:** nothing today. The atlas guide (#1128) isn't built, and no public route reads the atlas (D455). When it is, a place to stay is on it only once a scout has proved it, never from the open data or a name alone, and then as any entry that isn't bookable: the area, never a contact, a rate or an exact pin.
- **What it does to R23:** the grid asks each open area for this kind too, three located and one bookable by default, so the share covered drops until some are found.
- **Why:** about 1,470 of the starter places are somewhere to stay, and none of the eight kinds says so.
- **Replaces:** in D454, that the kinds are eight. Builds on D453, D455, D482.
