## 2026-12-30 — D470: A trip has a To and a From, and both stay on the phone

- **Decision (#1270, slice 2; Josh picked concept D on 30 December, boards LD-E1 to E6, LD-S1 to S4, LD-P1 and P2):**
  - **To leads in both doors** and starts as "Senchi and the Volta" (`DEFAULT_TO`, one place in the code). **From is asked only in Near you** and in Tell me's "Starting from?" chip, and adds the journey. Either one, set anywhere, shows everywhere: Experiences, the Stays door, a stay's page and the planner.
  - **Kept on the phone:** To as `senchi:near-to`, beside From's `senchi:near-from`, by the same rules (a town's name and its place to about a kilometre). **Forget my place** forgets both. The privacy notice says so.
  - **Where they are going never leaves the phone,** whichever map company is chosen: its fields look in our own list only, and times around it are our own estimate. Where they start follows D467 and D468: on the phone with our own list, and with a company chosen only what the sheet said before the tap. No address carries To or From, and no request carries To: Tell me takes the place out of the words it hands to the planner (a day it understood goes as `on=<date>`). The exception is the pages whose address is a place, `/near/<place>` and `/stays/near/<place>`, which a guest opens by tapping a link that says so.
  - **So Tell me and the Stays door find towns only,** from our own list. A hotel or a landmark would have to go to a company, which Josh hasn't said yes to for this: his D468 yes was for the road from Near me and the map. It waits for him, with the notice changed first (#1304).
  - **One trip has one time by road.** The planner's drive is the same estimate as everywhere else, to the day's first stop with a place, else the stay, and is named after it ("About 2 h to Akosombo"). It is the same both ways. System → Planner's **Accra to Senchi by road** now only covers a day with nothing on the map, and its default moves from 90 to 110 minutes, which is that estimate (a unit test holds the two together). A value saved in the back office stays as it was saved.
  - **A booking keeps the drive it was made with** (`rules.planner_day.driveMinutes`), so its card and live day never move when the estimate does.
  - **How far "near" reaches** is a setting: System → Planner, **A stay is near a place within** (`near_you.reachMinutes`, 120 minutes). The Stays door offers shorter steps up to it.
  - **A bed is suggested with its nearness said,** not ranked by it: the picks and their order are still the suggestion rules' (D275). "Somewhere closer to dinner" swaps the bed for the nearest one that fits, with Undo, and never adds a stop.
- **Left out, not faked:** "Tell me when I have one" on the panel for a place with nothing near (#1303: it needs a table, and this has no migration).
- **What it changes:**
  - D182: the home row is "Near <To>" once a To is chosen, sorted by the time from there. "Near you", sorted from From, stays while there is none.
  - D352: When and who is **Where and when?** on the Stays door, with Where as its first row. A stay's own page keeps its sheet.
  - D382: the road's stops can be tapped, and set To. Its privacy rule, as D468 left it, stands for From; To never leaves the phone.
- **Why:** A asked where first, B where you are. Josh wanted both, woven into the screens the site has.
