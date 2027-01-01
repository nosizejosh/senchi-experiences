# 27 Planner: the day against the sky (#111, D40)

The planner is the first piece of "the experience before the experience" (D40). It has three parts; this file covers the first, and grows as the others land.

1. **The day against the sky** (built): `/plan/:theme`.
2. **Shape it** (built): drag a stop to a new time, tap it for earlier, later, swap or remove, tap free time to add something, or say it.
3. **Keep or skip** (built, solo): `/plan/:theme/ideas`, a deck for building your own day, with a plain list for scanning and assistive technology. Friends on the same deck come with group trips (D31).

## Files

| File | What it does |
|------|--------------|
| `layers/catalogue/app/pages/plan/[theme]/index.vue` | The page: boarding pass (date, group), the sky timeline, the meter and the talk bar |
| `layers/catalogue/app/pages/plan/[theme]/ideas.vue` | Keep or skip (#111): the deck, the list, what's kept and its total |
| `layers/catalogue/shared/utils/deck.ts` | `buildDeck()`, `decide()`, `undecide()`, `cleanDeckState()`, `planLink()`, `KIND_WORD`, and the words on a card |
| `layers/catalogue/shared/utils/dayLayout.ts` | `layoutDay(stops)`: times for each stop (the guest's own where they chose one), drives, free gaps, clashes and the end of the day. `moveStop`, `nudgeStop`, `insertStop` change the order and times. `guessKind()` reads the kind of an unpublished stop from its slug and label |
| `layers/catalogue/shared/utils/planChange.ts` | `parsePlanChange(text, today)`: who is coming (`parseWho()`, which When and who reads too, #957) and a date. `parseStopChange(text, stops)`: "move lunch to 3pm", "skip the cruise" |
| `layers/catalogue/app/composables/usePlanStore.ts` | Keeps the plan (occasion, date, group) in IndexedDB `senchi-planner`, falling back to memory |
| `layers/catalogue/app/composables/usePlannerDock.ts` | The dock's real height, for the footer's room under it, and where the chat's newest line lands: `chatPlace()` (#826) |
| `layers/themes/app/composables/useSpeech.ts` | The mic: Web Speech API (en-GB), only when tapped, hidden where the browser has none |
| `layers/themes/server/api/themes/[slug].get.ts` | Now returns each published stop's `kind` |

## Where the numbers come from

- **Prices and availability:** only `POST /api/plan/quote` (D39, `docs/code/26-quote-engine.md`). The page re-asks whenever the date or group changes (250 ms after the last change) and never adds up prices itself; the total shows only when every stop is priced, otherwise "so far".
- **Vehicles (#1083, D419):** with `vehicles` in the quote, `lowestVehicle()` moves a stop to the lowest-priced one that can be taken, unless it is `chosen` and still can be; never while the booking sheet is open. The page's own `vehicles` adds what the server isn't told: a flight home a vehicle can't make (`homeProblem()`), and children's seats before they are priced. `VehiclePick.vue` (loaded only then) lists them. `chosen` is set by a tap, a vehicle named in the talk box, a link, a group's plan or the concierge, and is saved with the plan. `toAdd` lists a ride once, at its lowest price: products of one ride share `ride` in `GET /api/experiences`.
- **Times:** `layoutDay` suggests them; partners confirm theirs. Every time and length below is System → Planner's (`rules.planner_day`, `near_you`, `airport_pickup`, #661, D275), passed as `opts.rules`, `opts.road` and `opts.airportWait`: the planner reads them with the page (`GET /api/planner-rules`, `usePlannerRules()`), and a booking's trip card and live day use the ones it kept (`booking.rules`, `layoutRulesOf()`). The defaults: pick-up 07:00 when there is a transfer, the drive by the travel estimate to the day's first stop with a place, the same each way (90 minutes with nothing on the map, D470), 15 minutes between stops, starts on the half hour, lunch not before 12:00 and dinner not before 18:30, a partner's start times win when they have them, the drive back not before 17:00, free time shown when it is 45 minutes or more, a stay ends the day ("The night by the Volta", check-in not before 14:00). Add-ons take no time.
- **Kinds:** the theme API gives every stop's kind, drafts included (#164); `guessKind` reads it from the slug and label only for a stop with no product, in the order transfer, stay, day pass, meal.
- **Order:** stops keep the occasion's order, except that dinner closes the day unless the guest moved it (#165). Only a transfer from Accra makes the pick-up, the drive and "Home in Accra"; other transport (to a venue) sits with the stop before it (#166). A stop laid out after its last scheduled start says so.

- **What a stop covers:** `GET /api/experiences` carries each published product's `included` and `excluded` lists (#191); the stop sheet shows them under the stop's name. Drafts show nothing.
- **What happens when you book (#192):** under the day, a fixed note says how booking works (pay by mobile money or card, each partner confirms, the plan and contacts on WhatsApp), that nothing is paid yet and that there is no booking fee on top (the platform's share is inside the guest price, D35). The 1% levy line waits for the accountant (#59).

## Trips with nights (#173, #174)

- An occasion with a stay is a **trip**: the pass says "Your trip", the occasion page says "Plan your trip", and the pass gains a **Nights** stepper (1 to 14). The occasion's own number comes from its seed (`"nights": 2` lands in `theme.content.nights`); the quote is asked for that many nights.
- The first day ends at check-in (from 14:00) and "2 nights" with the dates. Then a **day row** ("Mon 7 Dec, the day you leave"): check-out at 11:00 (an assumption until lodges give their own) and, with a return transfer, "Check out and drive back to Accra" and the time home.
- The place names come from the transfer's own words ("from Accra") until booking asks for the guest's pick-up point.

## From the Stays door, and Stay the night (#196)

- **Day by day (#201):** each stop carries a `day` (0 = arrival, `nights` = the day you leave; saved on the phone). With two or more nights, or any stop after the first day, the sky shows every day (one night with everything on the first day stays compact): the first day to check-in and the night, each day in between from 09:00 (an empty one is **a free day** to fill), and the day you leave from check-out at 11:00, then the drive home after its last stop with a transfer (`layoutDay`, `runDay`). A stop's sheet has **Which day** chips (`moveToDay`, which drops any time the guest set); dragging moves a stop only among its own day's stops; filling a gap adds to that gap's day; fewer nights move later stops to the day you leave. A stop closed on its day offers **Another day**. The quote gets `{ product, day }` for stops after day 0.
- `?stay=<slug>&with=<a,b@1>&date=&nights=&guests=` on `/plan/:theme` starts a fresh trip (each kept stop on its day, `slug@day`): the kept stops, then the stay, with labels from `GET /api/experiences` (or the occasion's own). The date must be after today and within 18 months; anything not published is dropped by the quote engine as usual (#168). The address is then cleared, so a reload keeps the guest's own changes (saved on the phone). A stay's page (`/stays/<slug>`, D49) uses the occasion **A stay at Senchi** (`stay-by-the-volta`, D44); **Book this stay** sends no `with`, so the trip is the stay alone. The guide's reply names each stop mid-sentence with `midSentence()`, which keeps unit codes such as "F3" capitalised (#232).

The stop sheet shows all the stop's photos (`option.photos`, else the cover) in `PhotoGallery variant="sheet"`; tapping one opens the full-screen viewer over the sheet, and Esc closes the viewer only (#228).
- **Make it a night? / Or stay the night? (#196, #207):** on a day trip with no stay, the best-fit stay from `GET /api/stays/suggest` (one night) is offered under the day, with my reasons; units put together show each with its share ("for 8"). The heading is **Or stay the night?** when the day's end says home after 21:00, otherwise **Make it a night?**. **Stay the night** adds it (or them) as the last stop with one night (the drive home moves to the next morning, from check-out); **Keep it a day** hides the offer until the page is reloaded.

## Where you sleep (#207, D46)

- **Spend and Feel** under the pass: tap chips (Light, Middle, A treat; Quiet, Lively), tap again to clear; saved on the phone. The talk bar sets them too (`parseStayWish()`: "on a budget", "a treat", "quiet", "lively").
- The planner asks `GET /api/stays/suggest` 200 ms after the date, group, children (read from the wishes, `childrenIn()`; a cot counts as one, #866), nights, spend, feel or the trip's having a stay changes, for the occasion, and keeps the options (best first). A stay for adults only the guest came with gives way when children are coming, and I say so. Through a company's booking link it asks with `POST` and the link's token, and the lists show the company's prices (#641, D285, `docs/code/52-companies-and-invoices.md`).
- **My pick:** a stay stop with `auto: true` is mine (the occasion's own stay starts that way; so does one added from the night offer). When the top option differs from it (or its beds are shared differently), I put the top option in its place, each unit with `guests` when there's more than one, and say "For 10, I picked F1, the big flat and F2, a flat for two: …". The card says "I picked it: …" while it's mine. A stay I picked doesn't make the plan "shaped" (no "Your version of", no Start over).
- **The guest's pick:** a stay's sheet lists **Other places that sleep all of you** (up to 4, with the total and why). Tapping one makes it theirs (`auto` off). It stays theirs while it's still one of the options; the shares are redone if the group changes, and if it can no longer sleep everyone I pick again and say why.
- **Tight and roomier (#214):** an option where a unit holds more than it suits (`comfortableFor`) is `tight`: still offered, "Best for one, tight for two", 2 points lower. The API names the cheapest roomier option that costs more (`roomier: { key, names, morePesewas }`); the card, sheet and night offer say "F2, a flat for two is GH₵586 more and roomier", and the card's **Take it** picks it.
- **Minimum nights (#215):** the API leaves out stays that take more nights than the trip, and lists them in `tooShort`. A stay the guest picked that becomes too short (fewer nights) stays theirs, locked: "At least 2 nights when you arrive on a Saturday. I can't book it for 1 night." with **Make it 2 nights**, and the reply says so; I don't swap it.
- **The points are a setting (#216, D48):** `suggestStays(candidates, ask, limit, weights)` scores with `SuggestWeights` (`DEFAULT_WEIGHTS` and `WEIGHT_LABELS` in `staySuggest.ts`). The server reads them from the `stay_suggest.weights` platform setting (`getSuggestWeights()`, `layers/catalogue/server/utils/suggestWeights.ts`, cached a minute, cleared on save); `mergeWeights()` falls back to the default for anything missing or out of range. Each option carries `breakdown: [{ label, points }]`, which add up to its score. The ranking itself is `stayOptions()` (`layers/catalogue/server/utils/stayOptions.ts`), shared by `GET /api/stays/suggest` (no scores) and the admin preview (with scores).
- **System → Suggestions** (`/admin/82brands/system/suggestions`, sys-admins): `GET /api/admin/suggestions` (the points, defaults, labels, last saved), `PUT /api/admin/suggestions` (every key, whole points 0 to 20, band limits in pesewas with middle not below light; audited as `suggestions.weights.update` with each change, e.g. `tight: 2 → 3`), `POST /api/admin/suggestions/preview` (a trip and optional unsaved points; ranks up to 20 options with scores, changes nothing). All three check `requireAuth` and `isSystemAdmin` first.
- Several stays check in together (`layoutDay` puts every stay at check-in). The quote gets `{ product, guests }` for units put together, and refuses shares that don't add up to the group.

## Shape it (D40, D41)

- **Three ways to change a time (#187), so nobody has to drag:**
    1. **The time beside a stop is a button** (dotted underline and a small chevron). It opens the stop's sheet at **Start at**: a row of time chips from `startOptions()`, the partner's own start times when it has a schedule ("The times Dodi World runs"), otherwise every half hour in the stop's window (lunch 12:00 to 15:30, dinner 18:30 to 21:00, anything else 07:00 to 19:00), always with its time now (filled) and my suggestion ("my pick"). A red dot marks a time that would clash or bring the group home late; picking it still works and the reply says why ("Heads up: …"). Picking my suggestion unpins the stop.
    2. **Drag by the hand.** Each 22 px is half an hour. A bubble by the finger shows the new time big and what the drop would do (`previewStart()`: the clash, a late return, or "Fits. Let go to move it here."), and a dashed outline stays where the stop was.
    3. **First visit:** a dark callout on the first stop that can move, with a hand that presses and slides: "Changing a time? Hold the hand and drag, or tap the time on the left." It goes for good after **Got it**, the first drag or the first tap on a stop (`localStorage` `senchi:planner-hint-seen`; it shows again only where storage is off). Still with reduced motion.
- **Tap a stop:** a sheet with my tip (or the clash), **Start at** (above), "Or swap for" published products of the same kind (experiences and day passes count as one), and "Remove from my day".
- **Tap free time:** a sheet of published products that fit the gap, in length and in hour: each is tried in `layoutDay` first and left out if it would clash (no dinner at 16:00, #160). An extra (a cake, a set-up) joins the stop before the gap at its time (not offered on a free day, which has no stop before). Anything else goes where it naturally falls after the stop before the gap (15 minutes on, a lunch from 12:00) and isn't pinned, so a stop with a schedule moves to its own start once the quote brings its times; it's offered only if it lands inside the gap. The reply names the stop before it or the day ("Added island cruise on the Volta to Sat 12 Dec."), not a time (#201).
- **Clashes** come from `layoutDay` (D41): starting before the stop before ends or before arrival, lunch outside 12:00 to 16:00, dinner before 18:30, or a time off the partner's schedule. The card and its node turn red with the reason; nothing is blocked.
- **Closed or full that day (#176):** the stop is locked: red, no hand, no Earlier or Later, and moving it by voice gets "a new time won't help". It offers **Change the day** (opens the calendar) and **Remove it**; its sheet offers swaps. It will also block booking (the "Before you book" check, slice 3).
- **Wishes (#175):** the free-time sheet has a box ("A massage, kayaking, a nap…"). A wish is kept with the plan on the phone under "Your wishes for your host" and goes to the host with the booking request; nothing is sent before then. When the plan is shared, its wishes go with it and the group sees them (#868, D377, `docs/code/44-groups.md`).
- **The When field** opens the calendar from anywhere on it, laptops included (`showPicker`, #171).
- **The end of the day** carries a note when home in Accra is after 21:00 (#162). An emptied day has no rows, only the message and Start over (#161).
- **Dates:** the When picker runs from today to `horizonDays` ahead (548 by default, System → Bookings, #657), the quote engine's own limit (#170), read on the server with the page (`useBookingWords()`).
- **Undo** steps back through the last ten changes; **Start over** returns to the occasion's own day. A shaped day says "Your version of" on the boarding pass.
- **No longer offered:** if a stop the guest added was unpublished since, the quote engine names it and the planner takes it out with a one-line note ("Celebratory riverside lunch is no longer offered, so I took it out."), then prices the rest (#168).
- **Prices:** a shaped day sends `stops` (slugs in order) to the quote engine (D41). Times never go to the server.

## The talk bar

**One button (#213):** `TalkButton` (`layers/themes/app/components/TalkButton.vue`, also used by `TellMe`) is the only button in a talk box: the mic while the box is empty, a send arrow once there's text, and a pulsing stop while listening; Enter sends. Without speech-to-text it's always the send arrow, dimmed while the box is empty. The send arrow takes the occasion's accent in the planner (`--talk-send`) and the primary colour elsewhere. Icons swap with a short turn, off with reduced motion.

`parseStopChange` reads changes to one stop: "remove", "skip", "drop" or "no" plus a stop's name, or a stop's name with a time ("lunch at 2:30", "move the cruise to 10am", and hours in words as speech-to-text may write them, "three pm", "two o'clock", #169; 1 to 6 without am or pm read as afternoon). The stop is the one whose name shares the most words with what was said. `parsePlanChange` understands group sizes in digits or words ("6 people", "six of us", "make it 8") and dates (today, tomorrow, this or next weekday, "13 March", "the 14th"; a past day of the year rolls to next year). It reads adults, children and a cot as well (`parseWho()`, #957, D408): `setWho()` puts them on the plan with `whoAfter()` (everyone in the group) and `wishesWithWho()` ("Travelling with 2 children", "A cot, please", which the stay suggestions read), and the reply says who was counted. Anything else gets a reply saying what it can change for now. The reply speaks as "I" (D36). Nothing typed or said leaves the browser except the date and group sent to the quote API, unless the AI concierge is on (D248): then what none of these parsers understood (and, in the chat start, what "what should the day have" didn't) goes to `POST /api/concierge/chat` with the plan on screen; its change is applied with `shape()` (Undo, **New**) and priced again by the quote engine. Off, offline, failing or past its limit, the reply is the one above. `docs/code/53-concierge.md`.

## Privacy and security

`/plan/*` is a public guest page (`docs/code/16-security-baseline.md`). It calls only public APIs, holds nothing on the server and stores no contact details. The saved plan lives in the guest's browser, until the guest shares it with a group (D160): then the group's copy lives on the server.

## Checks

Unit tests: `tests/unit/catalogue/day-layout.test.ts` (including moving, nudging, inserting and clashes), `tests/unit/catalogue/plan-change.test.ts`. Smoke: a shaped day is quoted from the occasion's own stops in any order, a draft from elsewhere and a repeated stop are refused, and `/plan/lake-day-out` answers signed out with the boarding pass and no rates, a coming-soon occasion says it can't be planned yet, an unknown one is 404, and the occasion page links to its planner.

A saved list (#229, D51) can open the planner with `?with=a,b` and no stay: the day starts with just those things and I say "Here's your day: …". Unknown or unpublished slugs are dropped; with none left, the occasion opens as laid out.

## Build your own (#111, D67)

An empty day with the mood set, for guests who want none of my plans.

- **Address:** `/plan?mood=<escaping|celebrating|work|events>` (`pages/plan/index.vue`) redirects (302, on the server) to `/plan/<anchor>?own=<mood>`; no mood or an unknown one is `own=day`, "Your own day". `ownAnchor()` (`shared/utils/ownDay.ts`) picks the first bookable occasion in the mood in the home page's order, else the first bookable one; none bookable is a 404.
- **What the anchor gives:** its look, its group size limits and its policy (the deposit, D67), because the quote engine prices a day under an occasion. Not its stops: `ownDay()` is empty, so the day starts empty and **Clear my day** empties it again.
- **The pass:** "Build your own" and `ownTitle()` (A getaway, A celebration, A team day, A family gathering, Your own day), no tagline. **Back home** goes to `/`.
- **The empty day:** three ways in. **Keep or skip ideas** (`/plan/<anchor>/ideas?own=<mood>`; the deck and **See my day** keep `own`), **Add by kind** (`ADD_KINDS`: a sheet of published products of that kind not already in the day, each added at the end of the list unpinned, so the layout puts it where it belongs), and **Tell me** (focuses the talk bar). Under them, up to four bookable occasions in the mood ("Or start from one of my plans").
- **Words to stops:** `parseAddStops(text, options, inPlan)` (`planChange.ts`): a word of a product's name scores 2, a word for its kind ("lunch", "boat", "cake") 1; one product per mention, best first; up to three in the order said; nothing when the guest says no. The talk bar tries it whenever the words don't change an existing stop, on any day, so "add a cake" works on my plans too.
- **Saved on the phone** under `<anchor>:own` (plan and deck), so an own day and the occasion's own plan never overwrite each other.

## The chat start (#111, chosen 6 December)

Before the sky, a conversation under the pass: Direction C's live pass with the one-question-at-a-time tiles (design canvas, "Chosen" row).

- **When:** `?chat=1` on `/plan/:theme`: from **Plan your day / trip** on occasion pages, and every own day (`/plan?mood=` adds it, with `said=` from Tell me). On an occasion's own planner the words from Tell me's sheet show first, and a day or a number in them answers that question (#827, D351). Rendered on the server, so the first question and its tiles are in the HTML. A plan already on the phone skips it (for an own day, one with stops), and so do the Stays door, saved lists and keep or skip, which arrive with `with`/`stay` and no `chat`.
- **The questions** (`planChat.ts`, unit-tested): `chatSteps()`: "what for" only on an own day, "how many" only when the occasion's group size gives a choice (Romantic weekend doesn't ask), then "what should the day have". `chatQuestion()` words them; the first on an occasion is "Let's plan your lake day-out. Which day?".
- **The tiles:** `whatTiles(mood)` (three per mood and **Something else**, which asks for the guest's own words); `whenTiles(today, startDay)` (the occasion's own day after today, its theme's `startDay`, a Saturday unless set (#167, D187, #679, D294), then the next, **Pick a date**, which opens the pass's own calendar); `groupTiles(min, max)` (up to four within the group size; a range asks **Exactly how many?** with − and +); `feelTiles()` (one published thing per kind not yet in the day, the occasion's own first; **Surprise me** on an empty own day adds the occasion's stops; **That's it**). Tiles arrive one after another in the occasion's motion mood (`m-arrive`; 90, 120 or 50 ms apart, all at once on Still pages, docs/code/37) after a short typing pause (450 ms), shrink a little when pressed and buzz where the phone allows (#113); none of the movement with less motion.
- **Words:** the talk bar answers the question instead of changing the plan: `parsePlanChange` for a day and a group (answering those questions too; children alone don't answer how many, so I ask "And how many of you in all?"), `parseAddStops` for things to add, and on "what for" the words become the day's name (`dayName()`: at most 40 characters, the date and group words trimmed off). Anything else gets a nudge to tap a tile.
- **The pass shows every answer:** in the chat it stays in view (sticky under the header) with a tail listing the last three stops at their times; When and Who change as answered; an own day's name replaces its title ("A birthday" under "A celebration") and is saved with the plan (`SavedPlan.name`). The total is in the dock as always, from the quote engine.
- **The end:** **That's it**, the last answer, or **Show me my day** (top right) closes the chat, says "Here's your day. Shape it however you like: tap a stop, drag it, or tell me." and drops `chat` from the address, keeping `own`.
- **Checks:** smoke (the first question server-rendered on an occasion and an own day, the occasion page links with `?chat=1`, redirects keep `said`), `scripts/flow-check.mjs` (a tile asks the next question; That's it opens the sky), axe and Lighthouse on `/plan/lake-day-out?chat=1`.

## Keep or skip (#111, D40)

`/plan/:theme/ideas`, reached from **Or build your own from ideas** on a bookable occasion's page and **Build your own from ideas** on the planner's boarding pass.

- **The cards (`buildDeck`):** the occasion's own stops first, published ones in the occasion's order and then those still being set up (they can still be quoted, "Price to confirm"), then other published things to do by kind: getting there, experiences, food, day passes, extras. Other stays aren't cards; the planner offers the night that fits the group (#207). An occasion's own stay is a card. At most ten, because the planner takes up to ten kept stops. The page asks `/api/experiences` on the server and keeps only what a card shows.
- **A card:** photo (the first one eager), kind, name, partner and duration, the guest price and its basis (`guestPricePesewas`, never a group total worked out in the browser), and how it confirms (`confirmWords`). **Tell me more** turns it over: what's in it, what isn't, the group limit, and a link to its page when published. Each side hides half-way through the turn, so neither shows through.
- **Deciding:** drag the card past about a quarter of its width (Keep or Skip fades in as it leans; a short drag springs back), tap the cross or the heart, or focus the card and press the left or right arrow. Vertical drags scroll the page. Reduced motion skips the fly-off and the turn. Each decision is read out ("Kept island cruise on the Volta. 4 more to go."). **Undo** steps back up to 20 decisions. Kept things show as chips under the deck, each with a cross to take it out.
- **The list:** "see them all as a list" in the line under the heading shows every card by kind, each with a Keep / Kept toggle (`aria-pressed`).
- **The end:** "That's every idea. You kept 2 of 7.", with **See my day** and **Look at the 5 I skipped** (back in the deck).
- **The total:** the dock asks `POST /api/plan/quote` with the kept stops (and nights when a stay is kept), 250 ms after a change, and shows the total, or "so far" and how many prices are to confirm. Group size and the date come from the plan saved for the occasion, else two people next Saturday; the group can be changed with − and + in the top line.
- **See my day:** `planLink()` opens the planner with `?with=` the kept stops in deck order (a kept stay as `stay=`, with `nights`), `date` and `guests`, the same address the Stays door and saved lists use. The planner lays them out and says "Here's your day: …".
- **Saved on the phone:** decisions go in the planner's IndexedDB store under `deck:<occasion>` (`usePlanStore().loadDeck`, `saveDeck`); a card no longer in the deck is dropped on load.

## Plan it together (#99, D160)

`?together=1` (Home's "Going with friends?", #1131) opens it once by itself when the day has its stops, two on an own day, and then leaves the address with `chat` and the rest. It goes along through the occasion's page, Tell me (however often they tell me again, #1226), the ideas and `/plan?mood=`, and does nothing on a group's own plan (`?g=`).

Beside **Share this plan**, **Plan it together** opens `GroupJoinSheet` (groups layer, loaded on tap) to share the plan with a group: the plan as saved (`theme`, `name`, `date`, `guests`, `nights`, `stops`) goes to `POST /api/groups`, and the guest lands on `/g/<code>` (`docs/code/44-groups.md`).

`?g=<code>` opens the group's plan instead of the phone's, for an organiser only (the member's token is on this phone and the group says `me.organiser`). It is never saved on the phone; a bar says "You're changing the group's plan" with **Save for the group** (the `plan` action with the `planRev` it opened with; 409 when another organiser saved first) and **Back without saving**. Book works as usual from here.

## Rooms put together in the prices (#867, D376)

`cheapestTogether()` (`stayOffers.ts`) gives `nightOffers()` and `rangeOffer()` the cheapest rooms of one place when no one stay is free for the group: the sets `suggestStays()` makes, priced by `quoteDay()` with each room's share. `readOnSale()` says which rooms go together (`places`: supplier and key, and the whole a room is part of). `GET /api/stays` answers the same as `together`, for the Stays door's panel; its link opens the planner with every room as a stop. The planner sends the stays the guest has as `keep` when it asks for suggestions, so the answer holds them while they fit, however they rank, and `sameRooms()` compares them in any order.

## The day moves on (#863, D374)

`useBookableDays()` (booking layer) gives today and the first and last day people can book, and looks again on the hour and when the page is seen again. The planner, the Stays door, a stay's booking box and the When and who sheet read it, so a tab open past midnight, or past the hour same-day bookings close, never offers a day that has gone. The planner's own day then moves to the first that can be booked, said in the reply (or the chat, once the day was answered); a group's plan stays as the group has it. The server's floors use the same `earliestBookable()`; `planDay()` skips them for a booking or a group's plan that exists (#916).

## The dock (#826)

The meter, its hints, the reply and the talk bar are one bar fixed to the bottom (`.dock`). Its height changes as the plan does: about 180 px at rest, 290 with a reply and a flight to add, 380 with the line about the AI helper. Nothing assumes a height.

- **The page ends above it, footer and all (#841):** `useDockSpace(dock, { guess })` (`layers/themes/app/composables/useDockSpace.ts`) watches a fixed bar with a `ResizeObserver` and sets `--dock` on `<html>`; the guest layout's footer takes it as bottom padding, so its links end above the bar. The server draws a guess (16rem here) until it's measured, and a page with no bar sets nothing. Any guest page with a bar fixed to the bottom calls it: the planner, keep or skip, a group's plan and the memories album do. `flow-check.mjs` scrolls to the end of the first three at phone and laptop size and fails when a footer link is under the bar.
- **In the chat, the newest line shows whole:** after each message, each new set of tiles and each change in the dock's height, `showNewest()` scrolls the newest bubble, with the tiles that answer it, into the room between the pass and the dock.
- **The pass gives way when that room is too small** (a browser's bars, a tall dock): it slides up under the header by `--pass-up`, its last stops staying in view longest. With still too little room, the bubble shows whole and the tiles run on under the dock, a scroll away.
- **As the chat opens** the page stays put unless the dock covers the first question.
- `scripts/flow-check.mjs` walks the chat at 390 × 844 and 390 × 664.

## Take the plan with you (#96)

Under the day, **Share this plan** and **Add to my calendar**; occasion pages have **Share** by the breadcrumb.

- **Share** (`ShareButton.vue`, themes layer): the phone's own share sheet (`navigator.share`, so WhatsApp and the rest) with a title, one line and the link. Without a share sheet (most laptops) it copies the link and says "Link copied. Paste it in WhatsApp or anywhere."; if copying isn't allowed it opens WhatsApp with the link.
- **The plan's link** (`planShareUrl()`, `tripShare.ts`): the planner's own address, `/plan/<occasion>?stay=&with=a,b@1&date=&guests=&nights=`, the one the Stays door, saved lists and keep-or-skip use. It names stops by slug and carries no prices or times; whoever opens it gets the same stops, date and group, priced fresh by the quote engine, and shapes their own copy. A stay I picked is sent as the stay. An occasion page shares its own address without anything added to it.
- **Opening the link (#808, D346):** `readPlanLink()` reads the address as the page is made, and the server draws the link's own day: its stops, date, group and nights, the drop-off offer and the night I'd offer. Only the products it names (and the airport drives) travel with the page. The phone prices the day, and once it's idle clears the address and loads the full list for swaps: all of it at once kept a phone busy for half a second. If the products can't be read on the server, the phone lays the day out as it opens. A group's plan (`?g=`) comes first.
- **Calendar** (`calendarEvents()`, `buildIcs()`): a `.ics` file, `<occasion>-<date>.ics`, made in the browser from the day's layout. One event per stop at its time (an hour when it has no end), the pick-up as 15 minutes, each drive for its minutes, and a stay from check-in to 11:00 on the day you leave. Times are written in UTC (Ghana's time all year). Each event has the meeting point as its location when the product has one, the plan's link, and "Times are my suggestions until you book and each partner confirms theirs." Event ids are `<occasion>-<date>-<n>@senchi`, so adding the same plan again replaces events in calendars that follow ids. Text is escaped and lines folded at 75 bytes without splitting a character.
- **Directions** (`mapsLink()`, `phoneMaps()`, `maps.ts`): to the meeting point's pin, in the phone's own maps app (#1307, D484). A place with no pin, or with only a town's own point from the seeds, is searched for by its words with ", Ghana" added. On product pages, in the planner's stop sheet, on the booking page and on a shared trip. `GET /api/experiences` carries `meetingPoint` and `meetAt`.

## No signal (#31, #255)

- The plan saves to IndexedDB on every change, online or not, and the service worker serves the planner page from the phone when there's no signal (`pwa-options.ts`, `senchi-pages`). A plan changed offline survives a reload.
- When a quote fails, `requote()` clears `quote`, because a price for the plan as it was is wrong for the plan as it is (D39). The dock then shows "Not priced yet", or offline "Priced when you're back online", and the status line gives the offline note.
- `offline` follows the window's `online`/`offline` events and `navigator.onLine`. On `online` the planner re-quotes if the last quote failed or is missing.
- `scripts/offline-check.mjs` is the exit test, and the smoke test runs it against the production build. It opens the planner so the worker takes control, goes offline, changes the group, checks no price shows, reloads offline, checks the group and stops, goes online and checks the new price arrives with no tap.

## What it downloads (#1081)

Opened from a shared link the planner is the heaviest guest page: 180,615 bytes of JavaScript in 21 files, of the 204,800 a page may have (D53). It was 201,444 in 47. `node scripts/guest-scripts.mjs` measures it in a minute and says what is left.

- **Room for a ride offer (#1122):** 24,185 bytes. Ride prices (#1121) built with this added nothing to the page. A guess for the offer, from what the planner has: the pick-up's card is 2.8 KB and the list of vehicles 1.4 KB, so 4 to 8 KB with its words and sums. Measure it on a day that shows the offer: a `Lazy…` piece with a `v-if` costs nothing on other days and all of itself on that one.
- **A new shared module** goes in a list in `guest-chunk.ts` ([30](30-quality-gates.md)): on its own it costs about 350 bytes more than its code. What only the planner uses goes in `plan`; what a light page wants one line of doesn't.
- **With no signal** only files already fetched are there, and a day is shaped with no signal (#31). So the sheets for a stop and for free time are in the page's own file. A `Lazy…` piece that first shows with no signal doesn't appear: that is so today for the offer to share cars after a second arrival (`PickupShare`). A ride offer needs a price, so a signal, and can be one.
- **Loading something once the page is idle saves nothing:** it counts the same.
- **Not `hydrate-on-visible`** for anything tapped: it drops a tap made before it wakes ([30](30-quality-gates.md)).
