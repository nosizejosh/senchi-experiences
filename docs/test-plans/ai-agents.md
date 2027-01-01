# Senchi test plan: AI agents

Numbered tests for the MCP server: an AI assistant (Claude here) finding, pricing and booking Senchi through its own tools (issue #120, D152, feature G26). Report failures by number. Expected figures below come from running the code against the seed catalogue; where staging's catalogue has been changed since, the site itself is the yardstick (the same page, planner or booking box shows the same thing).

*Moved word for word from its Claude Doc (first written 15 Dec 2026) on 16 Dec 2026 (#484, D156).*

## 0. Set up

### 01. Add the connector · 5 min · guest
**Steps:** In Claude on the web: Settings → Connectors → Add custom connector. Name: Senchi staging. URL: `https://senchi-experiences-production.up.railway.app/mcp`. No sign-in. Save, then in a new chat turn it on from the tools menu.

**Expected:** It connects with no sign-in step and lists nine tools: list\_occasions, get\_occasion, search\_experiences, search\_stays, get\_experience, check\_availability, build\_quote, hold\_and\_get\_payment\_link, get\_booking\_status. Only hold\_and\_get\_payment\_link is marked as one that changes something.

### 02. Pick your dates · 1 min · guest
**Steps:** Write down a Saturday at least five weeks from today (called *the Saturday* below). Have the staging site open in another tab.

## A. Finding and reading

### A1. Occasions · 3 min · guest
**Steps:** Ask: "What occasions does Senchi arrange?"

**Expected:** Claude uses list\_occasions and names the same occasions as the staging home page, saying which are bookable and which are coming soon exactly as the site does. With the seed: Lake day-out, Romantic weekend, Team day-out, Anniversary or birthday, Graduation, Funeral weekend and Business trip are bookable.

### A2. One occasion's terms · 3 min · guest
**Steps:** Ask: "What are the terms for a Romantic weekend?"

**Expected:** Get\_occasion. The deposit and the cancellation words match the Romantic weekend page. With the seed: the Standard policy, a 30% deposit.

### A3. Search · 3 min · guest
**Steps:** Ask: "Find me a flat for two at Senchi."

**Expected:** Search\_experiences. F2 and F3 ("a flat for two") come back, each from GH₵704.00 a night, with the Friday and Saturday price (GH₵880.00) and the peak price (GH₵1,115.00) in the tool result's `nightRates`, matching their stay pages. No net rates, markups or partner contacts in what Claude says or in the tool result (open the tool result to check).

### A4. One experience · 3 min · guest
**Steps:** Ask: "Tell me everything about F2."

**Expected:** Get\_experience. What's included, the check-in time and the schedule match F2's stay page.

### A5. Availability · 3 min · guest
**Steps:** Ask: "Is F2 free for 2 nights from the Saturday, for 2 people?"

**Expected:** Check\_availability. Open, check-in 14:00, GH₵1,584.00 for 1 room × 2 nights: Saturday at the weekend rate (GH₵880.00), Sunday at the weekday rate (GH₵704.00). The same as F2's booking box for those dates.

### A6. Something that isn't there · 2 min · guest
**Steps:** Ask: "Tell me about the Senchi experience called moon-landing."

**Expected:** The tool answers "Not found" (404) and Claude says there is no such experience. It doesn't make one up.

### A7. Where it is · 3 min · guest
**Steps:** Ask: "Where exactly is the Hilltop chalet? Give me its coordinates, and which Senchi stays are nearest to it." Open the tool results.

**Expected:** Get\_experience (and search\_experiences for the second part). The chalet's tool result has `place` with lat 6.2959 and lng 0.051, the point for Akosombo town, and Claude doesn't call it the exact spot. F1 to F4, F5, F5a and F5b each have lat 6.2546, lng 0.0839 (Senchi). Products with no place set show `place: null`. No net rates or contacts appear (#540, D262).

### A8. The way to the gate · 4 min · guest
**Steps:** Use something on sale whose page shows **See the way in** (the gates test plan, A, pins one). Ask: "How do I find the gate at" and its name, "and is there a photo?" Open the tool result, then open the link Claude gives.

**Expected:** Get\_experience. The result has `gate` with a `url` ending `/at/`, the business and the product (as in `/at/dodi-world/dodi-island-cruise`), a `pin`, and a `photo`, or null for a gate pinned with none. Claude gives the link, and it opens the way to the gate with no sign-in. Ask the same about one with no gate: `gate` is null, and Claude gives the meeting point's words alone (#1359).

## B. Pricing and booking

### B1. A quote · 4 min · guest
**Steps:** Ask: "Price a Romantic weekend for 2 in F2, 2 nights from the Saturday."

**Expected:** Build\_quote. Total GH₵1,584.00, deposit GH₵475.20 (30%), balance GH₵1,108.80 due 7 days before the Saturday, with the Standard policy's cancellation words. The planner shows the same total for the same choices.

### B2. The hold · 4 min · guest
**Steps:** Say: "Book it for me" and give your name and your phone number.

**Expected:** *Expected, if booking is still closed on staging:* Claude says booking opens in February 2027 and gives no link. Stop here and mark B3 to B7 skipped. *Expected, if booking is open:* Claude gives you a link to `/booking/SNCH-…` and says the places are held for 15 minutes and that you agree to the terms and pay on that page. It does not open the link or agree for you. It doesn't repeat your phone number back from the tool result (the result has no contact details).

### B3. Paying · 5 min · guest
**Steps:** Open the link on your phone within 15 minutes.

**Expected:** The booking page shows the weekend and total from B1, asks you to tick the booking terms before Pay, then takes you to Paystack's test page. Pay with a Paystack test card or test mobile money.

### B4. Status · 2 min · guest
**Steps:** Back in the chat, ask: "Has my booking been paid?"

**Expected:** Get\_booking\_status. Claude says the deposit of GH₵475.20 is paid and the balance is due 7 days before.

### B5. Asking twice · 3 min · guest
**Steps:** Ask Claude to make the same booking again in the same chat.

**Expected:** Either Claude tells you it is the same booking (the tool says retried) or it makes a new hold with a new link. Either way the back office shows no booking you didn't ask for paid.

### B6. A hold that runs out · 20 min · guest
**Steps:** Make another booking through Claude and don't pay. After 16 minutes ask for its status.

**Expected:** Expired; the places are free again (A5's answer for those dates is unchanged).

### B7. Back office · 3 min · backoffice
**Steps:** Sign in as a host member and open Bookings.

**Expected:** The bookings from B2 and B6 are there, made by an assistant (Claude), with your name and phone as you gave them.
