# 8 The guest site

**Who:** 82Brands staff.

## What guests see

- **Home** (`/`): "Escaping or celebrating?" Guests tap a card and the page turns to that mood and shows its occasions. Or they type, or say, what they have in mind ("Kojo's 30th by the water") and I suggest up to three occasions. The box has one button: the mic while it's empty, a send arrow once they type, and stop while they're talking. The mic appears only in browsers with speech-to-text and is used only when tapped. The planner's change box works the same way. Below, under "Or pick an occasion": a row of tabs starting with Work and teams and Events (Escaping and Celebrating come last, since the big cards already offer them). A tab and its big card do the same thing. The tab a guest taps moves to the front and shows its occasions as postcards in their own colours, swiping sideways on phones. Then "Near you" with experiences and their prices, and a note that group trips are coming. On an occasion page, "Tell me in your own words" opens the same box right there. A missing page shows the lost-boat 404 with a way back and the same box.
- **Each occasion** at its own short address, such as `/lake-day-out` or `/funeral-weekend`, drawn in that occasion's look. Every page shows:
  - a postcard with the occasion's name and tagline, then the summary;
  - the day as tickets, one per stop, naming the partner who runs it and its price once the product is published;
  - a price per person for the whole day, shown only when every stop is priced per person;
  - whether each stop is instant or on request;
  - group size;
  - how paying and cancelling work;
  - common questions.

  The funeral weekend page stays quiet: no tilt, motion or confetti, and "If the date moves" comes first.
- **Coming-soon occasions** (Honeymoon, Wellness reset, Diaspora homecoming) take sign-ups only.
- **Take the plan with you.** Under the day in the planner: **Share this plan** sends a link (WhatsApp or anything on the phone; on a laptop it copies the link) that opens the same stops, date and group for whoever taps it, with today's prices. **Add to my calendar** downloads a calendar file with each stop and drive at its time. Occasion pages have a **Share** button, and products with a meeting point have a **Directions** link that opens maps.
- **What's paid when.** Under the day, the planner's "What happens when you book" note says what's paid at booking and when the rest is due, from the occasion's policy: for example "GH₵598.80 when you book, and the other GH₵1,397.20 by Sat 6 Mar", or "GH₵1,644, all when you book" on a day trip or when the balance date has already come (D57). The rule, examples and how to change a policy: [Payment terms](11-payment-terms.md).
- **Build your own from ideas** (`/plan/<occasion>/ideas`), from a bookable occasion's page or the planner. One card at a time: the occasion's own stops, then other things to do. Swipe right or tap the heart to keep, swipe left or tap the cross to skip, and **Tell me more** turns the card over for what's included. The same ideas are a list one tap away. The bar at the foot shows the total for what's kept (from the same prices as the planner) and **See my day** lays them out in the planner. Choices are kept on the phone.
- **The planner** (`/plan/<occasion>`, such as `/plan/lake-day-out`), reached from "Plan your day" on a bookable occasion's page. A boarding pass holds the occasion, the date (next Saturday to start) and the group (within the occasion's group size). Below, the day runs down a sky from dawn to dusk: pick-up, the drive, each stop at my suggested time, free time, the drive back and when you're home. Each stop shows its price for the group once its product is published, "Price to confirm" until then, and "Partner confirms" or "Closed that day" from the partner's schedule. A bar at the foot keeps the total, how many stops are priced, and a box where guests type or say a change ("make it 6 of us next Sunday"). The plan is kept on the guest's phone, not on our server, so it is there when they come back. Prices come only from the quote engine. Until booking opens, the button at the foot is "Tell me when booking opens". Coming-soon occasions say they can't be planned yet; unknown ones give "Page not found". Occasions with a stay plan a trip: a Nights control on the pass (the occasion's own number to start), "2 nights by the Volta" with the dates, and the day you leave with check-out at 11:00 and the drive home. A stop that is closed or full on the chosen date is locked, with Change the day and Remove it. In free time guests can leave a wish for their host. Guests shape the day. To change a time they tap the time beside a stop and pick from a row of start times (the partner's own when it has a schedule; a red dot marks one that doesn't fit), or hold the hand and drag, with a bubble showing the new time and any clash before they let go; a one-time hint shows both on the first visit. Tapping a stop also lets them swap it for another published product of the same kind, or remove it. They can tap free time to add something that fits its length and its hour, or say what they want ("move lunch to 3pm", "skip the cruise"). A time that doesn't work (before the last stop ends, lunch after 16:00, off a partner's schedule) turns the stop red with the reason, and a day that gets the group home after 21:00 says so. Tapping a stop also shows what its price includes and doesn't. Under the day, "What happens when you book" says how paying and confirming work, that nothing is paid yet and that there is no booking fee on top. Undo and Start over are always there. Swap and add options appear only for published products, so they grow as you publish partners. Building your own day from scratch (keep or skip) comes next (#111).

Until booking opens, every occasion page shows **Booking opens in February 2027** and a sign-up form instead of a booking button. To open booking, set `NUXT_PUBLIC_BOOKING_OPEN=true` in Railway → Variables once payments are live (slice 3). To change the month shown, set `NUXT_PUBLIC_BOOKING_OPENS_TEXT`.

Visitors whose browser is set to the UK, the US or Canada, or a euro country see an approximate amount in pounds, dollars or euros beside cedi prices (Near you, experience pages, the planner's total). It comes from a public daily rate; guests always pay in cedis. Visitors in Ghana see cedis only.

**Two doors.** Guests start from **Experiences** (the home page) or **Stays**. On laptops and tablets the two doors sit in the middle of the header on every page; on phones they sit at the top of the home page. Stays asks "When are you coming?" (this weekend, next weekend, midweek, or **Pick a date**, which opens the calendar straight away), how many nights and how many people, then shows each published stay as a photo card with its price for those nights, four to a row on a laptop. The first four show at once; the rest appear as the guest scrolls down, or straight away with **Show all N stays**. Tapping a card opens the stay's own page, with its photos and a booking box that keeps the same dates and group. There guests either tap **Book this stay** (just the stay) or keep things to do on the day they want and tap **Book with N things to do**; both open the planner on **A stay by the Volta**, where nothing is paid until checkout. In the planner, a trip shows every day; tap a stop and pick **Which day** to move it, or tap a free day to fill it. On the Experiences side, **Make it a night?** shows a published stay, and in the planner a day that gets home after 21:00 offers **Stay the night**. Stays appear only once a stay product is published; until then the Stays door says lodges are being signed up and offers Ask a person.

**Where you sleep.** Under the planner's pass, guests tap what matters: **Spend** (Light, Middle, A treat) and **Feel** (Quiet, Lively), or say it ("quiet, on a budget"). I pick the stay that fits the occasion, the group, the nights and those taps, say why on its card ("I picked it: quiet, sleeps one, the lightest price I have"), and change it as they change things. When no one place sleeps the whole group, I put units at one place together, such as F1 and F2 for a team of 10, showing how many sleep in each. Tapping the stay lists **Other places that sleep all of you**; a place the guest picks stays theirs unless it can no longer sleep everyone. On a day trip, **Make it a night?** offers the best fit (it becomes **Or stay the night?** when the day ends after 21:00). Who a stay suits is set per stay; for now the test seed sets it, and the back office gets a place to edit it (#208).

**Tight and minimum nights.** A stay that suits fewer than it sleeps (the compact studio: a double bed, best for one) still takes a couple: the Stays door and the stay's page say "Best for one, tight for two", and the planner picks it only when it fits best (a light spend), naming the roomier option and what it costs more, with **Take it**. A stay with a minimum ("At least 2 nights when you arrive on a Saturday") shows **Make it 2 nights** on the stay's page and in the planner; the planner never suggests it for a shorter trip, and keeps it if the guest picked it, locked until they add the nights or choose another place.

**Senchi's own flats are test listings for now.** F1, F2, F3, the F4 garden flat and the studio appear as Senchi Retreat's stays, open every night, so the suggestions can be tested. Their descriptions say "Test listing; opens 2028", their prices are the brief's rate for F2 and F3 and estimates for the rest, and they go with the other test data before go-live.

Every guest page has **Ask a person** at the top: it opens WhatsApp with the support number and the page the guest is on. The number is `NUXT_PUBLIC_SUPPORT_WHATSAPP` in Railway → Variables (digits with 233, no plus); until it is set, it is Josh's number. Experience pages show what's included and not included right under the price.

## Sign-ups

A guest leaves a WhatsApp number or email and ticks the consent box; offers are a separate box, left unticked. Each person is kept once per occasion. The list will appear in the back office with the messaging work (slice 4). Until then it is in the database table `interest_signup`.

## Products and partners

`/experiences/<product>` and `/partners/<partner>` appear to guests only once a product is published (catalogue admin, #28). To check a draft, add `?preview=1` to its address while signed in as a sys-admin. You'll see a "Draft preview" banner, and search engines are told to ignore the page.

A published product's photos show on its Near you card, its ticket on occasion pages, the planner and the top of its page, with the credits under them. Until real photos are taken they are stock photos (catalogue manual, Photos). A product without a photo, or whose photo fails to load, shows the lake drawing.

## The look

Pages without an occasion (home, experiences, partners, sign-in) use the platform's look from the design system: white, warm ember buttons and the Plus Jakarta Sans font. Each occasion page keeps its own colours and fonts. Guests always see the platform brand. A host showing its own brand is a paid add-on for later (D38).

The back office uses the same font and ember for its main buttons. Partner organisations see deep lagoon buttons, so it's clear which side you are on.

## Search engines and AI assistants

The site tells Google, ChatGPT, Claude, Perplexity and other AI assistants what we offer, so they can find us and recommend us.
- **Sitemap and robots.txt.** `/sitemap.xml` lists every occasion page, published experience and partner. `/robots.txt` welcomes search and AI crawlers by name and keeps them out of the back office, checkout, bookings and sign-in.
- **llms.txt.** `/llms.txt` is a short Markdown summary written for AI assistants, and `/llms-full.txt` carries each occasion's questions and answers and each experience's details.
- **Public API.** `/api/v1/openapi.json` describes a read-only API that AI agents and partners' sites can use without a key: the occasions, published experiences and stays with guest prices, partners, and whether a product is open on a date for a group and what it costs. It books nothing; it sends people to the site's pages. Each address may make 120 requests a minute. Details for developers: `docs/code/31-public-api.md`.
- **Structured data.** Every guest page has hidden structured data saying what it is: the agency, the trip, its questions, the experience and its price, the partner.

All of it updates by itself within ten minutes of publishing or unpublishing. Drafts, placeholder partners and net rates never appear. To check what assistants see, open `/llms.txt` or `/api/v1/experiences` in a browser.

## Your own pages

The back office is at `/admin`. Signing in takes you there, and the guest site footer has a **Staff sign in** link.

**Photos.** Every experience and stay page opens with its photos: on a laptop one large and up to four small, with **Show all N photos**; on a phone a strip to swipe, with "1 / 5" in the corner. Tapping any photo opens it full screen; swipe or use the arrow keys, and Close or Esc goes back. In the planner, tapping a stop shows all its photos the same way. Up to six photos per product, set in the catalogue (see `09-catalogue.md`); the first is the cover.

**Saved (wishlists).** Every stay, experience and occasion card has a heart, and so does the top of each product page. One tap saves it: the first time into a list called **My saves**, after that into the list used last, and a message says which, with **Change list** and **Undo**. Change list shows every list with ticks, and a box to start a new one by name ("Mum's 60th", "Team day"); a thing can be in several lists. Tapping a filled heart takes it out of every list (with Undo). The heart in the header shows how many things are saved and opens **Saved**, where guests pick a list and can **Plan a stay with these** (or a day), **Share on WhatsApp**, **Rename** or **Delete** it. Anyone who opens a shared link sees the list and can **Keep this list**. Lists stay on the guest's phone; nothing about them reaches us except a count.

**Saves in the catalogue.** Catalogue → the products table has **Saves (30 days)**: how many times guests tapped the heart on each product in the last 30 days. It's a count only: we never know who saved it.

