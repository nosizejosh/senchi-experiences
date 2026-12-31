## 2026-12-30 — D469: The public API finds stays and experiences by road from a place, and stays have a list of their own

- **Decision (#1270, slices 2 and 5):**
  - **`GET /api/v1/stays`**, and `near=` with `within_minutes=` on it and on `GET /api/v1/experiences` (API 1.8.0). The MCP server gains `search_stays`, and `near` and `within_minutes` on `search_experiences`, both taken from v1's description.
  - **`near` is a town in Ghana or `lat,lng`.** Its whole name, however it is written ("Téma", "Cape Coast, Central Region"). Part of a name is refused with what it could be, never guessed: Nkwanta is a town we don't list, not Duayaw Nkwanta. The answer gives the town's region, since two towns can share a name.
  - **A spot is rounded to about a kilometre** before it is used, answered or passed to a provider, as the phone's is (D382). What was sent is never in a refusal's sentence, in what a tool is told, or in our log: it can be where somebody lives. (The site's error answer gives a caller back its own address, as on every route.)
  - **Each result has `travel`** (`minutes` and `km`, one way), rounded as the site shows it, and the limit is held against those minutes: "about 1 h" is within 60.
  - **Something with no place, a transfer and an add-on** (not somewhere to go, D262) come last with `travel: null`, and are left out when there is a limit. We can't say they are inside one.
  - **The answer names that place `near`,** not `from`. In the guest screens "from" is where the guest starts, and a public field can't be renamed later, so `from` is left free for it.
  - **Without `near`, both lists answer as they did.** Prices are the stored guest prices; a group's price for its dates is still `GET /availability`, from the engine (D35, D39).
- **Always our own estimate, whichever map company is chosen (D467),** as on the /near pages. The API is open to anyone and its answers are kept for five minutes on the way; a company would charge for each, and Google's and Mapbox's terms let nothing of their roads be kept. So no company hears what a caller sent, a town or a spot. With a company chosen, Home can differ from the API by some minutes.
- **JSON-LD says where each thing is (D34),** on the property schema.org gives its type: `geo` on a stay, a `Place` with `geo`, named by the meeting point the page shows, as a trip's `itinerary` and on a meal's offer (or its service while it has no price). A transfer or an add-on has none.
- **Why:** an assistant could read each `place` and work the distances out, but not in the site's words or by the site's estimate, and it couldn't ask "a stay within an hour of Accra".
- **Adds to:** D55, D152, D182, D262.
- **Still to come under this number:** the Stays door at `/stays`, once Josh has picked its concept (D33). No migration.
