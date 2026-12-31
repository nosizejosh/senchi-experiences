## 2026-12-31 — D500: What guests look for and don't find is counted by a list of our own, and nobody is told until three want it

- **Decision (#1111):** three things guests do say what we lack.

  | What | What we keep of it | How it is counted |
  | --- | --- | --- |
  | The AI helper searches for something and finds nothing, in the planner's talk box or on WhatsApp | Which thing on our list it was, or `other`; the first day in the month they looked; and a code made from the phone and the thing | One for each phone or number, however often they ask or however they say it |
  | A wish left for the host with a booking | Nothing new. The note is read where it is, for the same list, on trips that were paid for. From a "no" on, the rest of the sentence counts for nothing | One for each guest |
  | "Tell me when" an occasion opens | Nothing new | One for each guest |

  - **The list is ours** (`WISH_TOPICS`): 48 things to do, each with the ways people say it. **No word a guest typed is ever kept or shown.** Something that isn't on it is counted as "other", so we see when the list is too short, though not what is missing. An earlier version kept two words of the search itself; two reviews showed that a name or something private could be one of them, and that anybody could choose the words on our page.
  - **Nobody is told what fewer than three guests wanted** (a setting, never under three). Until then it is a number: "2 other things were wanted by fewer than 3 guests". Searches and wishes are each held to that by themselves and never added up, since one guest can do both.
  - **What is on sale isn't unmet,** when its name says it in any of the ways people do. Its description isn't looked at: "on the way to Boti waterfall" sells no waterfall.
  - **Asks are deleted after 35 days** (a setting, 35 to 90: a month's report needs its first day). Each month's is a line of its own that goes by its own age, so asking again keeps nothing longer. They go switched on or off, and with the rest when a guest on WhatsApp asks to be forgotten. In the planner we don't know whose phone it was, so there is nothing to look them up by: those only run out.
  - **None of it goes to a model of ours.** A desk outside the app that holds a token for it (`read_asks`, D498) reads the things from our list and their numbers, as the page shows them, and the AI service that runs it sees them. It is never told how many wanted something fewer than three did.
  - **Each month's report is kept as it was made:** proposed, added, turned down, what went unmet, and how many people were enough. It is made before the asks it is made from are deleted. The Supply desk gets a task to say it is there.
- **The privacy notice says so,** under the AI helper and under booking notes, so its version is new (D133). **For Josh to read: it is his legal text.**
- **What it can't promise:** one person with three phones, or who clears their browser twice, counts as three. A wish said in a way the list doesn't know is missed.
- **What isn't counted:**
  - What somebody types in the planner's other boxes. The notice says those words aren't stored, and they still aren't.
  - Searches through the public API or the public MCP server: a stranger could send any number of those.
- **Why:** four guests asking for kayaks is a reason to go and find one. Who they were isn't.
- **Builds on:** D125, D134, D250, D354, D499.
