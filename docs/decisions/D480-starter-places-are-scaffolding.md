## 2026-12-31 — D480: Starter places are scaffolding: each one a scout proves becomes ours, and theirs is deleted

- **Decision (#1306; Josh, 31 December):** we begin from PlacesGH's open data for all of Ghana, in a table of its own. A scout goes to each place. What they prove becomes our own record, and what the open data said is deleted. By the time we are done there is no such table any more. Guests only ever see ours.
  - **How it comes in:** System → Starter places reads their public API page by page. No app of theirs, no Docker and no key.
  - **What comes in:** only the kinds a trip can use (sights, stays, markets and event spaces, hospitals, police, fire and pharmacies, fuel and toilets, landmarks, towns and neighbourhoods): up to about 17,500 of their 35,756 places and towns. Not schools, churches, mosques, banks, offices, courts or hamlets. **No phone numbers, addresses or photos:** a scout asks for those there.
  - **Ours is made and theirs goes in one step,** in the database, by one of four answers: put it on our map, make it a prospect, it isn't there, or we have it already. Only the id stays, so the next import doesn't bring it back. **Finish** deletes those too, and every row left.
  - **A place is proved by standing there.** The scout writes the name themselves, with the list's shown beside an empty box. The pin comes from their phone and can't be pasted. One that is the open data's own to the last figure is refused.
  - **Nothing of it counts.** A starter place is no atlas entry, isn't "located" for R23, and is never listed, priced or shown.
- **The licence (ODbL),** as we read it, and not a lawyer's word: it asks whoever publicly uses the data, or a database made from it, to credit it and share that database. We use it inside only, as a list of where to look, and what we publish is what our scouts wrote down there. System names the source and the licence.
- **Settings:** which kinds scouts see, the most on a phone and in a day, and two distances (`rules.starter`).
- **Why:** the atlas has a handful of entries and a scout starts each area from nothing. Around Senchi this gives 47 sights and stays to begin from.
- **Replaces:** #1306's first shape: a copy kept, credited to guests and read again each month. One source for #1111.
