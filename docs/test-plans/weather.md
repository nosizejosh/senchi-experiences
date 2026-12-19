# Senchi test plan: weather

Tests for weather-aware plans (#135, D181): forecasts for outdoor stops, the guest's warning, a move asked, and the partner's answer, or staff's for a partner with no login (#536, D229). Run them on staging. Real forecasts can't be ordered, so the test data sets a wind line so low that any forecast crosses it. Report failures by number (A2, C3). Expected results were worked out by running the code (`scripts/partner-portal-check.mjs` with a stand-in forecast, and the production build, 16 Dec 2026), not by hand.

## 0. Test data

### 0. A product to watch, and the switch · 15 min · sysadmin
**Steps:**
1. Read MET Norway's terms (https://docs.api.met.no/doc/TermsOfService) and, if you accept them, set `NUXT_WEATHER_USER_AGENT` on staging's Railway to `SenchiExperiences/1.0 (your email)`, then redeploy.
2. In the back office, Catalogue, open a partner's published product with two or more departures a day (for example the island cruise, 10:00 and 14:00). Set **Where on the map** to `6.2546, 0.0839`, switch on **Happens outdoors**, set **Warn guests at wind of (km/h)** to `1` and leave rain empty. Save.
3. Give the partner a login (partner logins plan, section 0) so someone can answer on the partner's Home.
4. Book that product for a date 2 or 3 days ahead at its later departure, with your own phone or email on the allowlist, and pay the deposit. If it is sold on request, answer yes as the partner.
5. Wait for the next hour's run (17 minutes past the hour, Ghana time).

## A. The warning

### A1. The forecast on the booking page · 3 min · guest
**Steps:**
1. Open the booking page from your booking link, after the run in 0.

**Expected:** a yellow card "Weather on <the product>" says the wind (and any rain) forecast at its time, "Forecast from MET Norway, checked <day and time>. The partner confirms any move.", with **Other options** and **Keep <its time>**; **Move to <time>** shows only when another departure that day is under the line, which with a 1 km/h line is rare. Under **The day**, the stop shows its forecast in a yellow pill ("Rain … mm, wind … km/h" or "Wind … km/h").

### A2. One warning · 2 min · guest
**Steps:**
1. Check your phone and email after the run.
2. Wait for the next hour's run.

**Expected:** one text (and one email if you gave one): "<site name>: wind of … km/h forecast for <product>, <day> <time>. …" with your booking link. No second message after the next run.

### A3. Other options · 2 min · guest
**Steps:**
1. On the card tap **Other options**.

**Expected:** every other departure that day, each with its forecast and "Ask for this", "Also wet" or "Full" (a full one can't be tapped).

### A4. Keep the time · 2 min · guest
**Steps:**
1. On a second booking set up the same way, tap **Keep <its time>**.

**Expected:** the card goes; the pill under The day stays. No more warnings for that stop.

## B. Asking to move

### B1. Asking · 3 min · guest
**Steps:**
1. On the card tap **Other options**, then a departure that says "Ask for this" or "Also wet".

**Expected:** the card says "Move asked: I've asked them to move <product> to <time>. Your plan stays at <old time> until they say yes." The day still shows the old time.

### B2. Only one ask at a time · 2 min · guest
**Steps:**
1. Reload the page.

**Expected:** the card still says the move is asked; no Move or Other options buttons.

### B3. Nothing offered on the day · 3 min · guest
**Steps:**
1. Set up a booking as in 0 for today, at a departure later today, and wait for the next run.

**Expected:** the card shows the forecast and "Use Ask a person at the top if you'd like to change anything.", with **Keep** but no Move or Other options. The text says "Ask us if you'd like to change anything."

## C. The partner's answer

### C1. Told once · 3 min · backoffice
**Steps:**
1. As the partner, check the partner's business phone and the owners' email within a minute of B1.

**Expected:** one text and one email: "Weather: move <product> on <day> from <old> to <new>? (<booking code>)", with the link to the partner's Home. No guest name or number.

### C2. Yes · 3 min · backoffice
**Steps:**
1. As the partner's owner, open Home. Under "Weather: the guest asks to move this", tap **Yes, move it to <new>**.

**Expected:** "Moved to <new>". The guest's booking page now says "Moved: <product> is now at <new>." and The day shows the new time.

### C3. No · 3 min · backoffice
**Steps:**
1. On another booking, ask to move as in B1, then as the partner tap **No, keep <old>**.

**Expected:** the guest's card says "They can't move it: <product> stays at <old>." with **OK, keep <old>**, which closes the card. The stop can't be asked to move again.

### C4. A member can't answer · 2 min · backoffice
**Steps:**
1. Sign in as a member (not owner or admin) of the partner and open Home.

**Expected:** the move shows without Yes and No.

### C5. Nothing without the switch · 2 min · sysadmin
**Steps:**
1. Remove `NUXT_WEATHER_USER_AGENT` from staging and redeploy; wait for the next hour.

**Expected:** no new forecasts are saved and nothing is sent; what was already shown stays.

## D. A partner with no login: staff answer (#536, D229)

### D1. Asking when the partner has no login · 5 min · guest
**Steps:**
1. Set up as in 0 with a product whose partner has no login (skip step 3, or use another partner with no owner or admin), booked at its later departure, and wait for the run.
2. On the booking page tap **Other options**, then a departure that says "Ask for this" or "Also wet".

**Expected:** the card offers **Other options** and says "The partner confirms any move." (not "Use Ask a person…"). After the tap: "Move asked: I've asked them to move <product> to <time>. Your plan stays at <old time> until they say yes."

### D2. Staff told once · 3 min · backoffice
**Steps:**
1. Within a minute of D1, check the host owners' email (on staging, Platform → Outbox if it is held).

**Expected:** one email "Weather: move <product> on <day> from <old> to <new>? (<booking code>)" saying "<partner> can't answer here yet: call them, then record their yes or no on the booking before the day:" with the link to the booking's page, and "Nothing moves until you record a yes." No guest name or number. The partner gets no text or email.

### D3. Yes on the booking's page · 3 min · backoffice
**Steps:**
1. As the host's owner or admin, open the booking from the link in D2.
2. Under the stop, tap **Yes, move it to <new>**.

**Expected:** before the tap the stop says "Because of the weather the guest asks to move this to <new>. Call <partner> if they haven't answered on their Home, then record what they said. Nothing moves until a yes." After it: "<product>: moved to <new>", "The guest is told by text and email."; the stop shows <new> and "Weather move to <new>: moved", and the history shows "Weather move: yes" by you.

### D4. The guest is told · 2 min · guest
**Steps:**
1. Within a minute of D3, check your phone and email, then open the booking page.

**Expected:** one text "<site name>: <product> <day> moved to <new>. <booking link>" and one email "<product> moved to <new>, <day>" saying "Good news: <product> on <day> now starts at <new>, as you asked." and that the price is the same. The booking page says "Moved: <product> is now at <new>." and The day shows <new>.

### D5. No on the booking's page · 4 min · backoffice
**Steps:**
1. On another booking set up as in D1, ask to move, then on the booking's page tap **No, keep <old>**.
2. Check the guest's phone within a minute.

**Expected:** "<product>: stays at <old>"; the stop shows "Weather move to <new>: not moved". The guest gets one text "<site name>: <product> <day> stays at <old>; the partner can't move it. <booking link>", and the booking page says "They can't move it: <product> stays at <old>."

### D6. A member can't record · 2 min · backoffice
**Steps:**
1. Sign in as a member (not owner or admin) of the host and open a booking with a move waiting.

**Expected:** the stop shows the guest's ask without **Yes** and **No**.
