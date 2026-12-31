## 2026-12-31 — D512: A guest allows one photo for public use, on that photo; an approver says who can be recognised; and any no stops it

- **Decision (#1101; how a photo gets in: Josh, 31 December):** issue #1101 took it that albums already hold a permission for public use. None did. D210 and the privacy notice said the opposite: nothing in an album is used, unless its adder and everyone recognisable agree in writing, outside the site. Asked, Josh chose this.
  - **The person who added a photo says yes, on that photo:** **Allow public use…** in the album. Not an organiser, not anyone else. One photo at a time, never the album. Kept with it: when, the version of the words they read, and whether they said AI was used.
  - **Never asked:** for a clip, the photographer's set, a photo marked Not in our story, or a quiet occasion (`isQuiet()`, a funeral weekend).
  - **Their yes isn't enough.** Whoever picks the photo records that nobody in it can be recognised, or that everyone who can has agreed in writing (a parent, for a child) and where that is kept. The approver's yes is to those words. So the rule of #133 and D210 stands.
  - **Everyone on the trip sees the yes,** on the photo and on the wall, so any of them can stop it.
  - **Any no counts at once,** approved or not: the adder takes it back, anyone marks it **Not in our story**, it is removed, its adder leaves the plan, or the album ends. The words go and the file can't be downloaded. After a Not in our story, the adder has to say yes again.
  - **Nothing is copied.** The queue names the album's item and reads it from the album's own store each time. So `destroyMemory()` stays the only thing that deletes a photo, and nothing of ours outlives the album.
  - **Our system administrators can open an allowed photo, and no other.** One nobody allowed answers as one that isn't there. The page shows no name, no trip's name and no link to the album.
  - **Only after the trip:** from a day after its last day (a setting).
- **What it can't do:** call back a file already downloaded. The sheet and the privacy notice say so.
- **For the lawyer, before the switch goes on for guests (#107):** the privacy notice's Memories section has new words (`privacy-2026-12-31-25e7e0fa`).
- **Design (D33):** Josh chose to see the row and its sheet in the pull request, not on the canvas first.
- **Why:** a guest can answer for their own photo, not for the faces in it. And a yes nobody else on the trip can see is one they can't stop.
- **Replaces:** in D210, "No route, page or job lets … anyone building marketing read an album", and that a photo reaches marketing copied by hand into the host's Files. The rest of D210 stands. Builds on D208, D240 to D243, D259 and D358.
- **Migration:** `memory_item` gets the permission; `content_item` is new, row-level security on, no policy.
