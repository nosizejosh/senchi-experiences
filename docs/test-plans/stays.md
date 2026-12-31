# Senchi test plan: stays

Finding a place to stay by how long it takes to reach by road (issue #1270, D469): the public API and the tools AI assistants use. Expected figures come from running the code against the seed catalogue; where staging's catalogue has changed since, the site is the yardstick: `/near/accra` shows the same times.

## 0. Test data

### 01. Open the address · 1 min · guest
**Steps:** On a laptop, open the staging site and add `/api/v1/stays` to its address. For section B, add the connector as in "Senchi test plan: AI agents", test 01.

**Expected:** A page of text (JSON) that begins with `{"stays":[`. No stay has `travel`, as you haven't said where from.

## A. The public API: stays by road from a place

Type each address after the staging site's own.

### A1. From Accra, nearest first · 3 min · guest
**Steps:** Open `/api/v1/stays?near=accra`, and `/near/accra` in another tab.

**Expected:** `near` is Accra. The `minutes` in each `travel` never go down as you read on. With the seed: Senchi's flats and the riverside room 110, the hilltop chalet 120, and `/near/accra` says "about 1 h 50" and "about 2 h" for the same ones.

### A2. Only what is close · 3 min · guest
**Steps:** Open `/api/v1/stays?near=akosombo&within_minutes=20`, then `/api/v1/stays?near=accra&within_minutes=60`.

**Expected:** The first has only stays with 20 minutes or fewer (with the seed: the lakeside family room and the hilltop chalet at 0, the weekend cabin and the riverside room at 20; no Senchi flat, which are 25). The second ends `"stays":[]`: an empty list, not an error.

### A3. A town, however it is written · 3 min · guest
**Steps:** Open `/api/v1/stays?near=Cape Coast`, then `?near=cape-coast`, then `?near=Cape Coast, Ghana`.

**Expected:** The same answer each time, `near` Cape Coast.

### A4. Part of a name · 2 min · guest
**Steps:** Open `/api/v1/stays?near=akim`, then `?near=nkwanta`.

**Expected:** Error 400 both times: "near could be more than one place: Akim Oda (Eastern), Akim Swedru (Eastern). Send the whole name of one.", then "near isn't a place we know by that name. Did you mean Duayaw Nkwanta (Ahafo)? Send its whole name."

### A5. A spot on the map is rounded · 3 min · guest
**Steps:** Open `/api/v1/stays?near=5.60371,-0.18702`.

**Expected:** `near` has 5.6 and -0.19, and the longer numbers are nowhere in the answer. The stays are in the same order as from Accra.

### A6. What it can't use · 4 min · guest
**Steps:** Open each: `?near=nowhere`, `?near=51.5,-0.12` (London), `?within_minutes=60`, `?near=accra&within_minutes=1h`, all after `/api/v1/stays`.

**Expected:** Error 400 each time, and `message` says what to send without repeating what you typed (`url` is the address you opened). London's says to use kotoka-airport for someone flying in.

### A7. Experiences too · 3 min · guest
**Steps:** Open `/api/v1/experiences?near=accra&kind=experience`, then `/api/v1/experiences?kind=experience`.

**Expected:** The first has `near` and a `travel` on each with a place, nearest first. The second has neither, as before.

## B. An AI assistant finds a stay

In a new chat with the connector on.

### B1. Within a time of a town · 4 min · guest
**Steps:** Ask: "Find me somewhere to stay within half an hour of Akosombo."

**Expected:** Search\_stays with near and within\_minutes 30. Every stay it names is 30 minutes or less in the tool result, and it says the times are estimates ("about"). It never calls Senchi Retreat lakeside or waterfront.

### B2. Nothing that close · 3 min · guest
**Steps:** Ask: "Any stays within 30 minutes of Wa?"

**Expected:** It says there are none that close, and names no stay as if there were.

### B3. A place it must ask about · 3 min · guest
**Steps:** Ask: "Stays near Akim, please."

**Expected:** The tool answers that Akim could be Akim Oda or Akim Swedru. Claude asks which one, or says which it chose.
