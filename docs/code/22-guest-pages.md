# 22 Guest pages (#26)

The public site: home, theme pages, product and partner pages, the interest sign-up and the privacy notice. Server-rendered, phone first, re-skinned per theme (`code/21`). Back office is under `/admin` (D30).

## Routes

| Address | File | Data | Notes |
| --- | --- | --- | --- |
| `/` | `app/pages/index.vue` | `GET /api/themes`, `GET /api/experiences` | v2 (#112, Direction C): "Escaping or celebrating?" as two answer cards that turn the page to the mood and show its occasions; a "Tell me" box with an optional mic that suggests occasions (`TellMe`, `layers/themes/app/components/TellMe.vue`, using `suggestOccasions` and `useSpeech`; the same component on occasion pages and the 404, #183; the answer comes in `TellMeSheet`, see "The slide-up sheet" below, #827, D351; a tie between an occasion that says why and one that says what goes to the why, #305); occasion tabs under "Or pick an occasion" (#152, #155), each row ending with `MakeItYours` (an empty day in the row's mood, #111): pressable tabs leading with Work and teams and Events (funeral weekend, homecoming; #182), with Escaping and Celebrating last because the answer cards already show them (ARIA tabs; arrow keys move, Enter picks). A tab and its answer card do the same thing: one `active` choice moves the tab to the front, shows it pressed in its group's colour, selects the card and turns the page for Escaping or Celebrating. Tabs glide (550 ms), the new row fades up (380 ms), the page colour eases over 700 ms, and all of it is instant with reduced motion. Only the active group's postcards show (`OccasionPostcard`: the occasion's accent in the platform font, #149), swiping sideways on phones and in a grid from tablets up. All panels are in the server HTML. The hero answer cards pick their tab too. Then "Near you" with published experiences and prices; "Going with friends?" (#1131), one link to `/?together=1#occasions`: the occasions then say what comes next, and `together=1` goes along to the occasion's page and the planner, which opens Plan it together once the day has its stops; the page's canonical address leaves such extras out. Public for everyone, staff included |
| (Near you) | `app/pages/index.vue` → `CardRail` | — | The home page's Near you row (#225) uses `CardRail` (`layers/themes/app/components/CardRail.vue`): four cards across from 1024 px, a swipe row with snap below that, never a browser scrollbar; round arrow buttons over the card edges on devices with a mouse when cards overflow, and dots for where you are |
| `/stays` | `layers/catalogue/app/pages/stays/index.vue` → `StaysHome` → `StayCard` | `GET /api/stays`, `GET /api/stays/nights` | The Stays door (#196, #1270, D469, D470): "Where to, and when?" answered in one box that opens Where and when (`WhenWho`, `WhenWhoSheet`), then published stays priced by the quote engine, gathered by town, nearest first. `/?start=stays` comes here (301). See "The two doors" below |
| `/stays/near/:place` | `layers/catalogue/app/pages/stays/near/[place].vue` | `GET /api/stays/near/:place` | Stays by road from a town (D469): the answer in a sentence, then the cards, with ItemList and `geo`. Towns our stays are in and the /near starting places; anything else is a 404; noindex, and out of the sitemap, with none within reach |
| `/stays/:slug` | `pages/experiences/[slug].vue` (alias) → `StayBooking` | `GET /api/experiences/:slug`, `GET /api/stays`, `GET /api/stays/nights` | A stay's own page (#227, D49): the product page with the booking box. Stays only (anything else is a 404); its canonical address is `/experiences/:slug` |
| `/<theme>` | `layers/themes/app/pages/[theme].vue` | `GET /api/themes/:slug` | Answer-first summary, sign-up or plan button, what's arranged, group size, payment and cancellation (from the policy preset), FAQs as `<details>` (work without JavaScript) and FAQPage JSON-LD. Unknown or hidden → 404 |
| `/<theme>` (v2) | `layers/themes/app/pages/[theme].vue` | `GET /api/themes/:slug` | Direction C (#112): a postcard hero in the occasion's colours that settles in once in the occasion's motion mood, or grows out of the home page's postcard (no motion, tilt or confetti on quiet occasions: `isQuiet()`); with a hero photo it shows the photo drifting slowly, and See it move when there's a clip (#113, `code/37-motion-and-media.md`), the answer-first summary, the day as tickets with each stop's partner and guest price where its product is published, a per-person total only when every stop is priced per person (`perPersonTotal()`), group size, paying and cancelling ("If the date moves" first on quiet pages), questions, and a link back to "Tell me" |
| `/experiences/<product>` | `layers/catalogue/app/pages/experiences/[slug].vue` | `GET /api/experiences/:slug` | Published products only. A host's own product names the host without a link: a host has no partner page (#750, D322). Guest price once the pricing engine sets it (slice 2); Product/Offer JSON-LD only with a price. **Questions** from the page's own facts (`productFaqs()`, `ExperienceQuestions.vue`, `hydrate-never`) and the same list as FAQPage JSON-LD (#50, D96). "When it runs" from the schedule (`whenItRuns`), closed dates, and places only if the partner shows them (#179). The meeting point has a **Directions** link (`mapsLink()`, #96) |
| `/partners/<partner>` | `layers/catalogue/app/pages/partners/[slug].vue` | `GET /api/partners/:slug` | Shown once the partner has a published product, so placeholders never appear |
| `/privacy` | `app/pages/privacy.vue` | none | **Draft** until #107 |
| `/terms` | `app/pages/terms.vue` | none | Booking terms, DRAFT until #107: the seller (config) as booking agent of licensed partners (D6, D7), prices, holds and paying, partner confirmation, late payments, cancelling (D75), weather, the booking link, safety, complaints. `noindex` |
| `/admin` | `app/pages/admin/index.vue` | none | Sends members on to their first organisation; otherwise says they have no organisation yet |

Every guest page sets `definePageMeta({ layout: 'guest', auth: false })`: no sign-in check runs, and the `guest` layout (`layers/themes/app/layouts/guest.vue`) draws the header and footer in the page's theme. Sign-in now lands on `/admin` (`redirectUserTo`), not `/`.

## An occasion's address (#880, D356)

An occasion's id (`theme.slug`) is kept in bookings, plans, offer codes and `/api/v1`, so it never changes. Its address may differ: `layers/themes/shared/utils/occasionAddress.ts` lists the ones that do (`stay-by-the-volta` is at `/stay-at-senchi`). `occasionPath(id)` and `planPath(id)` make every link, `occasionAt(address)` gives a page its id, and `layers/themes/server/middleware/occasion-address.ts` sends the old address on for good. A unit test fails a link written by hand.

## Before booking opens (D32)

`NUXT_PUBLIC_BOOKING_OPEN` (default `false`) and `NUXT_PUBLIC_BOOKING_OPENS_TEXT` (default "February 2027"). While closed, **every** theme page shows the "tell me when" form instead of "Plan this day", so the site collects leads before launch. Set it to `true` in Railway once slice 3 (book and pay) is live; then bookable themes show "Plan this day" (`/plan/<theme>`, slice 2) and interest-list themes keep the form.

## Interest sign-up

`<InterestSignup>` posts to `POST /api/interest` (`layers/themes/server/api/interest/index.post.ts`):

- **Needs** a theme that isn't hidden, a WhatsApp number or an email, and `consent: true` (the required tick). Offers are a separate, unticked box (PRD consent rules).
- **Phones** are stored as `+233…`. `024 123 4567`, `0241234567`, `233…` and `+233…` are accepted, and other countries in international form (`normalisePhone`, shared with the form).
- **The words agreed (#439, D133):** the form shows `interestConsentSentence()` (an interest-list theme's own `content.interest.consentText`, else the standard sentence) and sends it as `wording`; the server works the sentence out the same way from the published theme, refuses different words with 409 ("Reload the page") unless the page's `consentToken` (sent as `wordingToken`) proves this site showed them in the last 8 days; then it keeps those words and the privacy version the token carries (#493, D174; `layers/themes/server/utils/consentToken.ts`; only the public `GET /api/themes/:slug` signs, fresh on each request), and stores it in `consent_wording` (with `OFFERS_CONSENT` on a second line when offers were ticked and the version is today's) and the version in `consent_version`. So the form can't be sent from a theme's `?preview=draft` page whose sentence differs from the published one. Sentences and versions: `layers/themes/shared/utils/wording.ts`.
- **Once per contact per theme:** a repeat gives the same answer, so the response never reveals who is on a list. It renews that sign-up's time, words, version and offers choice (a fresh agreement, so D134's months start again) and adds no row.
- **When it opens (#715, D339):** `tellOpenings()` tells each person once; [58](58-whatsapp.md).
- **Limits:** 5 sign-ups per IP per 10 minutes (`server/utils/rateLimit.ts`, in memory, as auth is, D21), plus a hidden honeypot field.
- **Never logged or echoed.** The table has no tenant policy (`code/20`), so only the server reads it.

## Drafts and preview

Products and partners stay hidden from guests until published (#28 publishes them). A sys-admin can add `?preview=1` to a product or partner address to see the page with a "Draft preview" banner and `noindex`. The APIs never return net rates, partnership terms, estimate notes, contacts, licences or payout details.

## Search

Titles and descriptions come from each theme's `seo` wording. `robots.txt` allows everything except `/admin`, `/checkout`, `/booking` and `/api/`. The sitemap is #27.

## Checks

- **Unit:** `tests/unit/guest/guest-helpers.test.ts` covers phone and email checks and cedi display.
- **Smoke:**
  - the home page, signed in and out;
  - all 10 theme pages, each with its `data-theme`;
  - an unknown theme returns 404;
  - the privacy page and `robots.txt`;
  - draft products and placeholder partners return 404 to guests, and the preview has no net rate;
  - interest sign-up needs consent and is stored only once for the same number written two ways.
- **By hand (this pull request):** all 10 theme pages at 390 px, with no sideways scrolling and no console errors; the sign-up button stays disabled until consent, and the thank-you shows after sending.

## The error page (#181)

`app/error.vue`, inside the guest layout. A 404 shows a paper boat with a "?" drifting on the Volta, "This page drifted downstream.", **Back to the start**, **See the occasions** (and **Back office** under `/admin`), and `TellMe` to ask in place. Any other error says "Something went wrong on my side." with **Try again**. Both are `noindex`. Motion stops with reduced motion.

## The slide-up sheet (#827, D351)

`SlideSheet` (themes layer) is the one sheet for guest pages: `<LazySlideSheet v-if="open" labelledby="…" @close="open = false">`, or inside a component that is itself lazy, as both uses are. It is a `<dialog>` opened with `showModal()`: focus inside, the page behind inert, Escape, focus back to the opener. Slots: `#top` beside Close, the default (scrolls), `#foot` (stays). Pulling the handle past 110 px, or fast, closes it. No slide with reduced motion or Less motion.

- **`TellMeSheet`:** opened by `TellMe` with the words. Above the tiles, what I understood as chips to change (`useHeard`, `TellMeHeard`, #1270). `placeSaid()` finds a town in the words; it is taken out of every link below, and a day goes as `on=<date>`. `TellMePlaces` offers up to three towns under the box after three letters. Tiles: `/plan/<occasion>?chat=1&said=` for a bookable occasion, `/<occasion>` for one coming soon, `/plan?mood=&said=`, WhatsApp. The words stay in the browser until then.
- **`WhenWhoSheet`:** below.
- A sheet with a form of its own must not sit inside another form: put it beside it.

## The two doors (#196, D44)

Guests start from **Experiences** (`/`) or **Stays** (`/stays`). `StartDoors` (themes layer) draws them as two links, so each door has its own address, works without JavaScript and can be shared; the open door has `aria-current="page"`. On screens 768 px and wider they sit in the middle of the guest header on every page; on phones they sit under the header on the home page only, as the header has no room.

- **Experiences** is the home page as before. Near you leaves stays out; when a stay is published, **Make it a night?** (`MakeItANight`) shows the one nearest To with its stored guest price and a link to the Stays door.
- **Stays** (`StaysHome`, catalogue layer) starts on this weekend for two, or on the `date`, `nights`, `guests`, `children` and `cot` in the address, and writes a choice back there. It asks `GET /api/stays` after the page loads and 250 ms after a change.
- **To and From** (#1270, D470): `useTrip()` reads and writes both on the phone, after the page loads, so the server's page is always the usual place. The sums and words are `layers/catalogue/shared/utils/tripPlace.ts` (`staysByTown()`, `nearestStays()`, `travelLine()`, `reachSteps()`). `PlaceField` and `PlaceRow` are the field and the chips every sheet uses; `StaysMap` is the map, loaded on its tap.
- **When and who** (`WhenWho`, `WhenWhoSheet`; #827, D352, D353), **Where and when?** on the door: the line on the page and its sheet, for the door and, with `stay`, a stay's page. The dates, words and taps are pure (`layers/catalogue/shared/utils/stayNights.ts`): `quickAnswers()` and `weekendsAhead()` from the weekend and midweek settings, `tapDay()` for the calendar, `parseStayWords()` (`stayWords.ts`, with the sheet) over the planner's `parsePlanChange()`. Up to 14 nights and 10 people.
- `GET /api/stays/nights?guests=&children=&from=&to=&ranges=&stay=` (public, rate-limited 60 a minute): `nights`, each night's lowest price, whether it is free, `why` not (`taken`, `closed`, `small`, or `adults` when children leave nothing but stays for adults only, #866), the fewest nights from it and its peak dates' name (70 nights at most); and `ranges` (`2026-12-25:2,…`, 24 at most), each the lowest price on **one** stay free every night, with `rooms` and `sleeps` when it takes more than one; when no one stay is free for the group, on rooms of one place put together, named in `together` (`[{ slug, name, rooms }]`, #867, D376, `docs/code/27-planner.md`). `nightOffers()` and `rangeOffer()` (`stayOffers.ts`) only pick the lowest; the amounts and free nights are `quoteDay()`'s. It reads the same rows as `GET /api/stays` (`readOnSale()`), so the two agree; `room-inventory-check.mjs` holds them to it.
- `GET /api/stays/suggest?date=&nights=&guests=&children=&occasion=&spend=&feel=&keep=` (public, same limit, #207): up to 12 options, best fit first, and the stays named in `keep` (joined by `+`) while they fit, however they rank (#867), each `{ key, sleeps, why[], totalPesewas, picks: [{ slug, name, partnerName, photo, sleeps, rooms, guests, amountPesewas, unitLabel, availability }] }`. Options that are closed or full on any night are left out, and with `children` those for adults only, whose slugs come back in `adultsOnly` (#866, D375). Ranking: `suggestStays()` (`layers/catalogue/shared/utils/staySuggest.ts`; the scoring is in its header).
- `GET /api/stays?date=&nights=&guests=&children=` (public, rate-limited 60 a minute): published `stay_night` products, each quoted alone by `quoteDay()` for the nights and group (amount, unit label, note, and availability across every night: the worst night wins, so a weekends-only chalet isn't free Saturday to Monday; `tooSmall` and `sleepsUpTo` when all its rooms together can't sleep the group, #210; `minNights` when it's `too_short` for this arrival day, and `bestFor` when it suits fewer than it sleeps, #214, #215; `adultsOnly` and `cots`, #866: the page leaves out the first when children are coming, and says so). The card says "At least 2 nights when you arrive on a Saturday" with **Make it 2 nights**, or "Best for one, tight for two"; and **fits**: published experiences, meals and day passes, each with the days of the stay it's open or on request (`days: [{ day, date, startTimes, availability }]`, 0 = arrival to `nights` = the day you leave, #201). `together` is the range's price for rooms put together when no one stay is free (#867), else null. No rates, markups or contacts.
- A stay that's closed or full that night says so on its card, greyed. With no published stays the door says I'm still signing lodges up, with Ask a person.
- A card (`StayCard`) swipes through the stay's photos (arrows on hover, dots on top) and shows the price for the nights on the photo; the title is the one link a screen reader hears. It opens `/stays/<slug>?date=&nights=&guests=` so the page's price matches the card.

### A stay's page and the booking box (#227, #228, D49)

`/stays/<slug>` is the product page (`/experiences/<slug>`) with `StayBooking` beside it (sticky from 1024 px) or under it on phones:

- **When and who** starts from the address (bad values fall back to this weekend for two, by the stay's own weekend nights) and writes back to it, so a reload or a shared link shows the same price. The price comes from `GET /api/stays` for those values, 250 ms after a change.
- It says why a stay can't be booked: too small ("Sleeps up to 2, so it can't take 3 of you"), too short (**Make it N nights**), or full or closed on one of the nights. "Best for one, tight for two" and "The lodge confirms these nights" show as on the door.
- **Book this stay** opens `/plan/stay-at-senchi?stay=<slug>&date=&nights=&guests=` (and `children`, `cot`, which become wishes for the host, D354): the stay alone. **Things to do while you're here** lists what's open on each day (from the same reply's `fits`); keeping one turns the button into **Book with N things to do** and adds `with=slug@day`. The planner reads the address once and clears it (`docs/code/27-planner.md`).
- Drafts get no booking box (a sys-admin preview shows the page only).

**Photos (#228).** `PhotoGallery` shows a product's photos: on a listing from 768 px one large and up to four small (layouts for 1 to 5 photos) with **Show all N photos**; on phones a swipe strip with a "1 / 5" count. In the planner's stop sheet (`variant="sheet"`) it's a short strip. Any photo opens `PhotoViewer`, a full-screen `<dialog>`: swipe or the arrow keys, Esc or Close returns focus to what opened it. `GET /api/stays` and `GET /api/experiences` now return `photos` (all of them) beside `photo` (the cover).

The stay's page groups what's open by day ("Saturday", "Sunday, the day you leave"); keeping one on a day keeps it there (keeping it on another day moves it), and the booking button sends each as `slug@day` (#201).

## Ask a person (#189)

`AskWhatsApp` sits in the guest layout's header on every guest page, the error page too: **Ask a person** opens WhatsApp with the support number and "Hi! I have a question about this page: <address>". The number is `runtimeConfig.public.supportWhatsapp` (`NUXT_PUBLIC_SUPPORT_WHATSAPP`, digits with the country code); until the business line exists it defaults to Josh's number as a placeholder. `whatsappLink()` in `layers/themes/shared/utils/contact.ts` builds the link and returns null for a missing or broken number, which hides the button. On phones the header drops the Occasions link to make room.

## Who runs this (#194, #136)

Experience pages have a **Who runs this** box under what's included: the partner (linked, except a host's own product, D322) and what they do, then one line per fact on file, worked out on the server by `trustFacts()` (`layers/catalogue/shared/utils/trust.ts`) and returned as `trust` on `GET /api/experiences/:slug`:

- the day the host tried it in person (`product.tested_on`, a publishing check): "I tried it in person on 12 January 2027";
- each partner check the product's host keeps that is in date (`partner_check`, D166), required ones first, in its kind's own sentence with the month it runs to ("Boat registered with the Ghana Maritime Authority, until June 2027"); a check that ran out is not shown;
- a safety note for a water stop (a boat check is required, or the partner runs cruises) or a road stop (a transfer, a driver, or a roadworthy check), from `SAFETY_NOTES`: advice, not a claim about the partner.

Occasion pages' tickets (`ThemeDetails`, server-rendered, `hydrate-never`) show up to three `badges` per stop from `ticketBadges()` (checks first, "Tried 12 Jan" last) and the safety note inside the first water stop's ticket and the first road stop's ticket; `buildThemePage()` returns `badges` and `safety` per bundle item. Partner pages list the partner's checks in date kept by the hosts of its published products (never another host's record). JSON-LD gives checks with an issuer as the provider's `hasCredential` (`credentialsLd()` in `geo.ts`). Nothing else is claimed: no record ids, notes, documents, contacts or rates leave the server. Life jackets show on the page only from the check (or the product's Included list).

## Photos (#193)

`ProductPhoto` (catalogue layer) draws a product photo, or its slot when there is none or the photo fails to load. Unsplash links are fetched at the width the screen needs (`photoSrc`, `photoSrcset`: 320 to 1280 px); other hosts are used as they are. Lazy, except the experience page's cover. A partner's uploaded photo (#744, D324) comes at 480, 750, 1080 or 1600 the same way; outside the site (the public API, a link's preview) `photoAbsolute()` puts the site in front of its address. Where it shows:

- **Near you** cards on the home page: the cover, else the lake drawing;
- **occasion pages**: a square on each ticket for published stops;
- **the planner**: a square on each stop card (not add-ons), a banner at the top of a stop's sheet, and squares on swap and add options;
- **experience pages**: the cover at the top, the rest in a row, and the credits under them.

## Structured data (#50, D96)

`layers/catalogue/shared/utils/geo.ts` builds every page's JSON-LD (`ldScript()`, one `@graph` per page):

| Page | Types |
| --- | --- |
| `/` | `Organization` (82Brands), `TravelAgency` (logo `/icons/icon-512.png`, Accra address; no `contactPoint` until the business line, #189, since `NUXT_PUBLIC_SUPPORT_WHATSAPP` defaults to Josh's number), `WebSite` |
| `/<theme>` | `TouristTrip` with the day's stops as `itinerary` (an `ItemList`; published stops link to their page), `FAQPage` from the theme's seeded questions, `BreadcrumbList` |
| `/experiences/<product>` | An experience or day pass is `TouristTrip`, a stay `Accommodation` with `occupancy`, a meal, transfer or add-on a plain product; `Product` is added only with a price (search engines want an offer on every `Product`; an unpriced meal or transfer is a `Service`); `provider` only on trips and services, `brand` on products; `Offer` with a `UnitPriceSpecification` (person, group, car, night) once priced; where it is, when it has a place (`geo` on a stay, a `Place` as a trip's `itinerary` or on a meal's offer; none on a transfer or add-on; #1270, D469); `FAQPage` from `productFaqs()`; `BreadcrumbList` (Home, the partner, the product; no partner step for a host's own product, D322; for a stay, Home, Stays, the stay) |
| `/partners/<partner>` | `LocalBusiness` with what it offers, `BreadcrumbList` |

Every question in a FAQPage is on the page too (a `<details>` list): search engines require it, and `scripts/flow-check.mjs` checks it from the server's HTML. `productFaqs()` (`layers/catalogue/shared/utils/productFaqs.ts`, tests in `tests/unit/catalogue/product-faqs.test.ts`) answers only from the product's fields and leaves out a question whose fact is missing. To check a page by hand: Google's Rich Results Test or the Schema Markup Validator with the page's address.

Public APIs carry the cover only (`photo` on `GET /api/experiences` and on each published stop of `GET /api/themes/:slug`); the experience page gets all of them. JSON-LD has no `image` while photos are stock, so search engines aren't told a stock photo is the experience; add it with real photos (#50). Images come from third-party hosts until then; the security pass (#51) sets which hosts the CSP allows.

## Approximate pounds, dollars and euros (#195)

`useApproxPrice()` (catalogue layer) returns `about(pesewas)`: "about £18" for browsers whose language region is the UK (pounds), the US or Canada (dollars) or the euro area (euros); null for Ghana and everywhere else (`currencyForLocale`, `approxForeign` in `layers/catalogue/shared/utils/fx.ts`). It asks `GET /api/fx` only after the page has mounted, so nothing blocks the first paint and Ghanaian visitors never fetch it. Rounding: to the unit under 100, to 5 under 1,000, then to 10, so it never reads as more exact than it is.

`GET /api/fx` serves `loadFxRates()` (`server/utils/fx.ts`): the Exchange Rate API's open access endpoint (`open.er-api.com/v6/latest/GHS`, no key, updated daily), cached six hours and served stale while it refreshes; a failed fetch isn't cached and the route answers `{ rates: {} }`, so pages show cedis alone. The licence asks for "Rates By Exchange Rate API" with a link on pages that use the rates: it is in the guest footer on every page.

Shown on Near you cards (after the price), the experience page's price box, and the planner's meter line ("That's about £37; you pay in cedis"). Cedis are always the price charged.

## Scroll rows

A row that scrolls sideways with `snap-start` cards needs scroll padding equal to its side padding (`scroll-px-4` with `px-4`), or the browser snaps the first card to the screen edge (#180).

## The laptop calendar (#297, D186)

`openDatePicker(el, event)` in `layers/catalogue/app/utils/datePicker.ts` is called from the planner's When, on its `@click` and, after two frames, for the chat's **Pick a date** (the Stays door and a stay's page use the sheet's calendar, #827). On a mouse-and-hover device it stops the browser's own calendar (`event.preventDefault()`) and dynamically imports `calendar/laptopCalendar.ts`; elsewhere it calls `showPicker()` as before (a phone's picker).

- **`LaptopCalendar.vue`** is reka-ui's unstyled `Calendar*` parts with plain CSS from the design tokens (`.lc-*`, no Nuxt UI), Monday first, `en-GH`, six rows always. The field's `min` and `max` grey out the days outside them. It is a `role="dialog"` named "Choose the date: <the field's label>"; keyboard users land on the chosen day and move with the arrow keys, Page Up and Page Down; Escape closes it.
- **`laptopCalendar.ts`** mounts it in its own Vue app on `<body>` at the field's place (under it, or above when there are fewer than 380 px below), sets the field's value, fires `input` and `change`, and returns focus to the field. A second tap on the same field closes it.
- **Not in a page's own JavaScript.** Only `datePicker.ts` names the calendar, through `import()`; `guest-weight.test.ts` fails a static import or a use of reka-ui or `@internationalized/date` anywhere else in guest files, and `flow-check.mjs` fails if a script the page loads by itself holds the calendar's code.
- **The field is the value.** A date field stays a native `<input type="date">`: it is what the page binds, what a form sends and how a keyboard user types a date. The calendar fills it in.
- **Test with a mouse context** (`hover: hover`): Playwright's desktop Chrome; phone checks use `hasTouch` and `isMobile`, where `showPicker()` is counted instead.
