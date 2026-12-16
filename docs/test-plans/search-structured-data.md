# Senchi test plan: search and structured data

Each public page now tells search engines and AI assistants what it is and where it sits, and every experience and stay page ends with Questions answered from its own facts (#50, D96). Report failures by test number.

*Moved word for word from its Claude Doc (first written 15 Dec 2026) on 16 Dec 2026 (#484, D156).*

## 0. Set up

### 0. Set up: the test site; the Schema Markup Validator and Rich Results Test · 5 min · guest
**Steps:**

1. The test site after the #50 pull request is merged into develop, on a laptop and a phone.
2. **Schema Markup Validator:** https://validator.schema.org. Choose **Fetch URL**, paste a page's full address, and press Run test. It lists each item on the page with its fields and any errors.
3. **Rich Results Test:** https://search.google.com/test/rich-results. It shows what Google can show in its results. Google shows FAQ results only for a few kinds of site, so expect it to list Breadcrumbs, Product snippets and Organization, but not always the FAQ.
4. In the back office, find the published stay **Cabin for two** (partner "Test lodge: Weekend Cabins"), which section B changes. Put back anything you change at the end.

## A. What search engines read on each page

Run each page through the Schema Markup Validator (0.2). Every test also expects **0 errors**; warnings about missing photos or reviews are fine while photos are stock.

### A1. Home page: agency with logo and address; no phone · 3 min · guest
**Steps:** The home page `/`.

**Expected:** Three items: **Organization** (82Brands), **TravelAgency** (Senchi Experiences, a logo ending `/icons/icon-512.png`, address Accra GH) and **WebSite**. No telephone or ContactPoint anywhere: the WhatsApp number waits for the business line (#189).

### A2. Lake day-out: trip with its stops; FAQ and breadcrumbs · 3 min · guest
**Steps:** `/lake-day-out`.

**Expected:** A **TouristTrip** whose **itinerary** lists 3 items in order: Return transfer from Accra, Island cruise on the Volta, Riverside lunch. A **FAQPage** with 5 questions, the first "How long is the day?". A **BreadcrumbList**: Home, Lake day-out.

### A3. Funeral weekend: trip; FAQ and breadcrumbs · 3 min · guest
**Steps:** `/funeral-weekend`.

**Expected:** A TouristTrip whose itinerary lists the stops in the same order as the page's "Your day", a FAQPage with 5 questions, and breadcrumbs Home, Funeral weekend.

### A4. A stay: accommodation priced a night; FAQ and breadcrumbs · 3 min · guest
**Steps:** `/experiences/test-weekend-cabin`.

**Expected:** A **Product** that is also an **Accommodation**: occupancy at most 2 people, an Offer of 939.00 GHS with a **UnitPriceSpecification** "night". A FAQPage with 8 questions. Breadcrumbs: Home, Stays, Cabin for two.

### A5. A stay in Google's Rich Results Test · 3 min · guest
**Steps:** The same stay in the Rich Results Test (0.3).

**Expected:** It finds **Breadcrumbs** and **Product snippets** with no errors.

### A6. A partner page: business and breadcrumbs · 2 min · guest
**Steps:** `/partners/test-weekend-cabins`.

**Expected:** A **LocalBusiness** listing what it offers, and breadcrumbs Home, Test lodge: Weekend Cabins.

### A7. A draft preview says nothing · 3 min · sysadmin
**Steps:** A draft product's preview, `/experiences/<slug>?preview=1` while signed in as a sys-admin.

**Expected:** The validator finds nothing: a draft never says what it is.

## B. Questions on experience and stay pages

### B1. A stay's Questions and their answers · 5 min · guest
**Steps:** On the phone, open `/experiences/test-weekend-cabin` and scroll to the end.

**Expected:** **Questions** lists these 8, closed, in this order. Tap each to open it, and check the answer:

| Question | Answer |
| --- | --- |
| How much is it? | GH₵939 a night. |
| What's included? | Breakfast for two. A porch with a hammock. |
| What isn't included? | Dinner. |
| How many people does it sleep? | Up to 2 people. |
| How many nights do we need to stay? | Fridays and Saturdays at 14:00: at least 2 nights when you arrive then. |
| Is it confirmed straight away? | Usually, yes: it's booked as soon as you pay. If the day's instant places are gone, Test lodge: Weekend Cabins confirms it after you pay, or you get all your money back. |
| Can I cancel? | Cancel 14 or more days before for a full refund, 7 to 13 days before for half, and no refund within 7 days. Your occasion's terms may differ; the Book screen shows yours. |
| Who runs it? | Test lodge: Weekend Cabins runs it. It's sold by 82Brands, Accra. |

### B2. A meeting point adds Where is it? · 5 min · sysadmin
**Steps:** In the back office, give Cabin for two a meeting point ("Weekend Cabins gate, Senchi") and save.

**Expected:** Within ten minutes the page has a new second question, **Where is it?**, answered "Weekend Cabins gate, Senchi.". A4's FAQPage now has 9 questions.

### B3. A new included item · 3 min · sysadmin
**Steps:** Add "Late check-out" to what's included.

**Expected:** **What's included?** now ends "Late check-out.".

### B4. Own cancellation terms · 4 min · sysadmin
**Steps:** Give the stay its own cancellation terms (partner keeps 50% from 3 days before, 100% after).

**Expected:** **Can I cancel?** becomes "Cancel 3 or more days before for half, and no refund within 3 days.", with no line about your occasion's terms.

### B5. On request · 3 min · sysadmin
**Steps:** Change its booking to **On request**.

**Expected:** **Is it confirmed straight away?** becomes "No: Test lodge: Weekend Cabins confirms it after you pay. If they can't, you get all your money back."

### B6. Back to the start · 3 min · sysadmin
**Steps:** Remove the meeting point, "Late check-out" and the own terms, and set booking back to instant.

**Expected:** The page is back to B1's 8 questions.

### B7. Keyboard · 3 min · guest
**Steps:** On the laptop, with only the keyboard.

**Expected:** Tab reaches each question in turn, Enter opens and closes it, and the arrow beside it turns when open.

### B8. Screen reader · 4 min · guest
**Steps:** With a screen reader on the phone.

**Expected:** "Questions" reads as a heading, then each question as a collapsed item you can expand.

## C. Questions in llms-full.txt (#391, D154)

### C1. llms-full.txt carries a stay's Questions as its page does · 3 min · guest
**Steps:** Open `/llms-full.txt` on the laptop and search the page for `### Cabin for two`.

**Expected:** Under its details is `#### Questions`, then the same 8 questions as B1's table, in the same order, each in bold with its answer on the next line, word for word.

### C2. A change to the stay reaches llms-full.txt too · 4 min · sysadmin
**Steps:** During B2 (the meeting point saved), open `/llms-full.txt` again within ten minutes.

**Expected:** Cabin for two's Questions now has **Where is it?** second, answered "Weekend Cabins gate, Senchi.", as the page does. After B6 it is back to C1's 8.
