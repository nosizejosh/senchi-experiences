# Senchi test plan: near you

Tests for near you and planning from abroad (#131, D182): where a guest starts from, travel times on Home, the /near pages and prices and clocks from abroad. Run them on staging on a phone. Report failures by number (A2, B3). Expected results were worked out by running the code (`tests/unit/catalogue/near-you.test.ts` and the production build, 16 Dec 2026), not by hand.

## 0. Test data

### 0. Places on the products · 10 min · sysadmin
**Steps:**
1. In the back office, Catalogue, open each published experience and set **Where on the map**: the island cruise `6.2959, 0.0510` (Akosombo), the riverside meals and the resort day pass `6.2546, 0.0839` (Senchi). Save each. The test stays and Senchi's flats get a place from the seed (Senchi, or Akosombo for Hilltop and Lakeside) if they had none.
2. Leave one published experience without a place.

## A. Home

### A1. Choosing a place · 3 min · guest
**Steps:**
1. Open the home page. Beside **Near you** tap **Where are you starting from?**, then **Accra**.

**Expected:** the chip says "From Accra". Near you lists things closest first, each with "about 1 h 50 by road" (Senchi) or "about 2 h by road" (Akosombo); the product without a place comes last with no time. Under the row: "Travel times are my estimate by road on an ordinary day; Friday evenings out of Accra can take an hour more." and a link "Everything by travel time from Accra".

### A2. Near me · 3 min · guest
**Steps:**
1. Tap the chip, then **Near me**, and allow your phone to share its place.

**Expected:** the chip says "From where you are"; times change to yours. If you refuse, the sheet says "No place came back (perhaps it was turned off). Pick a place instead." and nothing changes.

### A3. Kept on this phone · 2 min · guest
**Steps:**
1. Reload the page, then open it in a private window.

**Expected:** after the reload the same starting place and order (it may move after the page loads); the private window shows the usual order and "Where are you starting from?".

### A5. Just looking · 1 min · guest
**Steps:**
1. Choose Accra, then tap the chip again and tap the **×** (Close) at the top of the sheet.

**Expected:** the sheet closes and the chip still says "From Accra", in the same order.

### A4. Not sorting · 1 min · guest
**Steps:**
1. Tap the chip, then **Don't sort by place**.

**Expected:** the usual order, no travel times, and "Where are you starting from?".

## B. A place's page

### B1. Bands · 3 min · guest
**Steps:**
1. Open `/near/accra`.

**Expected:** "Near Accra, by travel time" with the estimate line, **How far will you go?** (1 h, 2 h, 3 h, Any, with Any marked), and the band "1 to 2 hours" listing the Senchi things (about 1 h 50) and the Akosombo cruise (about 2 h). Stays are under "Worth a night". A line says how many things have no place yet ("… more things have no place on the map yet, so they aren't listed here."). At the bottom, links to the other places.

### B2. How far will you go · 2 min · guest
**Steps:**
1. Tap **1 h**, then **2 h**.

**Expected:** 1 h: "Nothing that close to Accra yet…" with **See everything**. 2 h: only the things up to 2 hours away (the meals and the cruise), no stays. The address shows `?within=1` and `?within=2`.

### B3. Another place, and one we don't have · 2 min · guest
**Steps:**
1. Open `/near/koforidua`, then `/near/nowhere`.

**Expected:** Koforidua lists the island cruise and the Senchi things, each "about 1 h by road", under "1 to 2 hours", with no Friday line under the heading (it shows only from Accra, Tema and the airport); `/near/nowhere` is the not-found page.

### B4. About an hour is within an hour · 1 min · guest
**Steps:**
1. Open `/near/koforidua?within=1`.

**Expected:** the island cruise and the Senchi meals and day pass, each "about 1 h by road" (not "Nothing that close to Koforidua yet"); no stays.

## C. Planning from abroad

### C1. Your money · 3 min · guest
**Steps:**
1. On the home page tap the chip, then **Pounds (£)** under "Planning from abroad?".

**Expected:** the chip says "From Kotoka airport", with "Landing at Kotoka? Use Ask a person at the top to arrange a pick-up."; prices on the cards show "(about £…)" beside the cedis, and so do experience pages and `/near` pages.

### C2. Your clock · 3 min · guest
**Steps:**
1. On a phone or laptop set to London time, open a booking page for a trip after 28 March 2027 (or set the computer's time zone to New York).

**Expected:** under The day: "Times are the plan, in Ghana time (GMT); each partner confirms theirs. Where you are, it is 1 hour ahead on the day." (New York: "4 hours behind"; a trip of two days or more: "on those days"). On a phone set to Ghana time, no clock line.

### C3. Back to cedis · 2 min · guest
**Steps:**
1. After C1, tap the chip, then **Cedis only**. Reload.

**Expected:** the sheet closes, the chip still says "From Kotoka airport", and no "(about £…)" shows beside any price, after the reload too, even on a browser set to the UK.

### C4. A trip across a clock change · 3 min · guest
**Steps:**
1. On a laptop set to London time, plan a weekend with a stop on Saturday 27 March 2027 and a stop on Sunday 28 March, book it, and open its booking page.

**Expected:** "Where you are, the clocks change during the trip: the same as Ghana on Saturday 27 March, 1 hour ahead on Sunday 28 March." (the UK's clocks go forward early on the Sunday).
