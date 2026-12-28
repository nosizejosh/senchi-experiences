## 2026-12-28 — D454: The kinds are data, the first area is Senchi to Akosombo, and the grid is held against R23

- **Decision (#1109; the area and the eight kinds: Josh, 27 December 2026):**
  - **The kinds** are on the water, craft, food, farm, culture, nature, nightlife and play. They are now data: a sys-admin adds, renames, retires or brings one back in System → Atlas. Scouts' phones get them with their work, and use the first eight until they have been online once. A retired one keeps what is in it and is offered to nobody. A key is never used again. They are the platform's, as occasions are, not one organisation's.
  - **The first area** is **Senchi to Akosombo**. The migration opens it where 82Brands exists. Its middle (6.25, 0.075) and its 8 km are ours: they take in the Senchi ferry and Akosombo with about 2 km to spare. Change them in System → Scouts.
  - **The grid** has a row for each kind and a column for each open area, with how many are located, how many are bookable, and how many are only heard of. **Located counts everything from located on,** so bookable is part of it. Each is held against R23's own limits (3 and 1), changed in System → Rules and nowhere else.
  - **Not counted as located:** what nobody may sell, and a business that said no. Known, they fill no gap.
  - **An entry's area** is the one its scout filed it under, else the open one its pin is in, else where somebody said it roughly is.
  - **Coverage is a measure:** the share of cells with enough, then each cell's two counts, worked out in one place, `atlasMeasure()`. The job that keeps the measures by day comes with #1087: until both are merged the page works it out when it is opened, and `atlas-private.test.ts` fails if the job keeps its placeholder.
  - **What is on sale already** is listed until someone says what kind it is; the grid can't count it before that.
- **Why:** a guest who finds one thing to do in a town finds none the second day. The rule needs a count that doesn't flatter us.
- **Replaces:** in D442, "the eight kinds, in code until that issue makes them data".
