---
title: Platform switches
order: 4
audience: [sys-admin]
---

# Platform switches

**Settings in the back office.** Some settings change from System instead of Railway, take effect within a minute and are recorded in System → Activity:

- **System → Concierge** (#61, D251): the AI concierge's monthly cap, the percent at which you get an email, and the rates its spend is counted at. Needs two-step sign-in and a reason ([32 The concierge](32-concierge.md)).
- **System → Suggestions** (#216): the points the planner gives when it picks a stay for a trip (made for the occasion, the feel and spend asked for, empty beds, units put together, tight, the host's own stay, on request, and the price bands for stays with none set). Change a number and the **Try a trip** list on the right re-ranks at once, with each stay's points broken down, before you save. **Save** applies them to guests; **Undo changes** goes back to what's saved; **Back to the defaults** puts the code's defaults in the boxes (save to apply). Sys-admins only.

## Railway variables

Some behaviour is controlled by **Railway variables** (service → Variables). Changing one restarts the service in about a minute; no code change is needed. Secrets (keys, passwords) also live only here: never in chat, email or code.

| Variable | Default | What it does |
| --- | --- | --- |
| `NUXT_TENANT_SIGNUP_ENABLED` | `false` | `true` lets any business make an account and apply to sell. It is no host until a sys-admin approves its application in System → Organisations ([02 Organisations](02-organisations.md#businesses-that-signed-themselves-up-82brands)). `false`: invitation only. |
| `NUXT_PAYOUTS_ENABLED` | `false` | `true` lets sys-admins send partner payouts, lets partners set where they're paid, and lets System → Payments' **Partner payouts** pay partners at checkout (#67). Leave `false` except while paying or testing. |
| `NUXT_GITHUB_ISSUES_TOKEN` | not set | The Test Lab opens a GitHub issue when a tester's failure is accepted (D64, #283 for how to make the token). Not set: reports can still be accepted, with no issue or linked by number. Corrective actions use it to read the security scan's issues, and do without it when it isn't set ([83](83-corrective-actions.md)). |
| `NUXT_GOOGLE_CLIENT_ID`, `NUXT_GOOGLE_CLIENT_SECRET` | unset | Both set: "Continue with Google" appears on sign-in. Invitations still apply. |
| `NUXT_PAYSTACK_SECRET_KEY` | test key | `sk_test_…` until go-live, then `sk_live_…` (slice 5). |
| `NUXT_PAYSTACK_WEBHOOK_SIGNING_SECRET` | unset | Set once Paystack shows a webhook signing secret; until then the older signature is checked. |
| `NUXT_SUPER_ADMIN_EMAILS` | — | Who is kept as `sys-admin` at every start. To change the email one of you signs in with (#711): take the old address out of here, wait for the restart, change it in **Settings → Profile**, then add the new address here. You stay a sys-admin throughout. While messages aren't live, put both addresses in `NUXT_MESSAGES_ALLOWLIST` first, or the link is held. |
| `NUXT_SUPER_ADMIN_INITIAL_PASSWORD` | — | Only used on an empty database. Delete it after the first sign-in. |
| `NUXT_PUBLIC_BRAND_NAME` | required | The platform's name (D355): browser tabs ("Payments · 82Brands · Show Up And Go"), the header, sign-in, emails, receipts and search engines. Until it is set, pages show Show Up And Go, and receipts and booking messages wait. |
| `NUXT_PUBLIC_BRAND_SHORT` | not set | The short form where there is little room: texts, the two-step sign-in page and the home-screen icon (`ShowUpGo`). Not set: the full name everywhere. The icon's label is never over 12 characters; a longer one becomes the first words of the name that fit. |
| `NUXT_PUBLIC_BRAND_TAGLINE` | not set | The line beside the name, "Have fun": in the header, the app's description (made when the site is built, so redeploy), and emails with good news: an occasion that opens and, while WhatsApp is on, booked, coming up and today. Not set: nothing is shown. |
| `NUXT_PUBLIC_BRAND_TAGLINE_QUIET` | not set | Its line on quiet occasions such as Funeral weekend, "Be there". Not set: a quiet occasion shows no line, never the other one. |
| `NUXT_PUBLIC_BRAND_URL`, `NUXT_PUBLIC_BRAND_CAMPAIGN_URL` | not set | The brand's own address, told to search engines, and the campaign address (a redirect; never on receipts, quotes or funeral material). |
| `NUXT_PLATFORM_ORG_NAME`, `NUXT_PLATFORM_ORG_SLUG` | 82Brands, `82brands` | The platform organisation created at start-up. |
| `NUXT_WEATHER_USER_AGENT` | not set | Weather-aware plans (#135, D181): forecasts from MET Norway for outdoor stops, warnings to guests and moves. Off until set. Set it to the site's name and a contact, like `ShowUpAndGo/1.0 (bookings@yourdomain)`, only after a person has read and accepted MET Norway's terms (https://docs.api.met.no/doc/TermsOfService). |
| `NUXT_META_ADS_TOKEN`, `NUXT_META_ADS_ACCOUNT_ID` | not set | Meta's ads (#1097): what our ad sets spent, and pausing one that costs too much. Asked only with both, and once Channel cost is on. How to get them: [90 Connect Meta](90-channel-cost.md#connect-meta). |
| `NUXT_CONCIERGE_ENABLED`, `NUXT_CONCIERGE_API_KEY` | not set | The AI concierge in the planner (#61, D250): on only with both, `true` and the model provider's key. Leave off until the model test has passed for the model (docs/concierge/model-test.md), the Data Protection Commission registration lists the provider, and the lawyer has answered on consent (D239). Its cap and rates are in System → Concierge ([32 The concierge](32-concierge.md)). |
| `NUXT_CONCIERGE_PROVIDER`, `NUXT_CONCIERGE_MODEL` | `anthropic`, `claude-haiku-5-5` | Which company and model the concierge uses: `anthropic`, `openai` or `gemini`, and that company's model name. Set them to the model test's winner. The privacy notice names the provider in use by itself; change the rates in System → Concierge with them. |
| `NUXT_GROUP_JOIN_CODE` | `true` | Shared trip plans (D161): `true` texts a 6-digit code to a Ghana mobile before someone starts or joins a group plan, so nobody votes as someone else. `false`: a first name and number are enough (use on staging while texts are held, or if SMS costs too much). |
| `NUXT_PWA_SELF_DESTROY` | unset | The guest app's kill switch: `true` and redeploy removes the app's saved copies and service worker from every phone. Only when a release breaks the app itself; delete it and redeploy afterwards. See `10-guest-app.md`. |

The full list with explanations is in `.env.example` in the repository.

## Groups and split payment

**System → Groups and split payment** sets the numbers a group's split payment runs on (#548, D191). Saving needs two-step sign-in, is checked and is recorded in System → Activity; new splits use the numbers within a minute, and a split already set keeps its deadline.

| Setting | Default | Range |
| --- | --- | --- |
| Hours the group has to pay after splitting | 24 | 1 to 168 |
| Deadline at least this many hours before the trip | 12 | 0 to 72 |
| Offer a split only with at least this many minutes to pay | 60 | 15 to 720 |
| Minutes a group booking is held while the organiser chooses how to pay | 15 | 15 to 120 |
| Smallest share | GH₵1 | GH₵1 to GH₵1,000 |

The deadline is the sooner of the first two. The hold applies only to bookings made from a shared plan; every other booking is held for the time [System → Bookings](#bookings-and-holds) sets (15 minutes), as the booking terms say. Whether an occasion's split is paid all at once or by deposit is set on the occasion (Themes manual, Status). The page also lists the rules that are never settings (D193).

### The organiser's reward

Whoever books a shared plan can get their own place free once enough people have each paid their own share (#1100). It is off to begin with. Under **The organiser's reward** set:

- **On or off.** Switching it off takes nothing from a group that has already booked.
- **People who have paid their own share:** 8 to begin with. The organiser isn't counted, and nor is a share the organiser covered.
- **How much of the organiser's place comes off:** all of it to begin with.

The plan says so before anyone pays, the price changes by itself, and an organiser who had already paid is refunded. Nobody gives one by hand. If Paystack refuses that refund, it is in System → Payments for a person.

It comes out of our margin, never from what a partner or the host is owed. **A trip with too little margin doesn't offer it, and the plan doesn't say why.** At our usual 15% markup a whole place needs about nine people, whatever number you set. A trip that is mostly the host's own flats usually has no room for it. On a booking's page it is shown as **The organiser's place**.

It isn't taken back by itself when a booking moves to a cheaper day: whoever moves it is told first ([17 Changing the date](17-bookings.md)). A change for the weather that the trip has no room for isn't offered, and the guest is told to ask us. Change the date with them, or agree something else.

## Bookings and holds

**System → Bookings** sets the numbers every booking runs on (#657, D270). The defaults are the numbers the site was built with. Saving needs two-step sign-in and a reason, says what changes before it saves, and is refused if someone else saved since you opened the page. A booking already made keeps the hold it was given; new bookings follow the new numbers within 15 seconds. The page keeps the history of changes, with who and why.

| Setting | Default | Range |
| --- | --- | --- |
| Places held while the guest pays | 15 minutes | 10 to 30 minutes (never longer than a checkout link is reused) |
| Bookings waiting to be paid per phone or email, on one stop | 3 | 1 to 10 |
| The first day people can book from | today (0 days) | 0 to 14 days; a product's own notice hours still hide the departures a partner can't make (#858) |
| Same-day bookings close at | No cut-off | 06:00 to 23:00, Ghana time. From that hour the first day is tomorrow, for stays and days out, on every page and for AI assistants. Trips already booked, and stops a host adds to today's request, carry on (#863) |
| The nights a weekend is | Friday and Saturday | what This weekend and Next weekend offer on the Stays door; a stay's own page goes by its own weekend nights, set with its rates (#827) |
| The nights a midweek escape is | Tuesday and Wednesday | never a weekend night (#827) |
| Weekends "Cheapest weekend" compares | 6 | 2 to 12; it shows only when they don't all cost the same (#827) |
| How far ahead people can book | 548 days (18 months) | 30 to 730 days |
| How far ahead departures are made | 120 days | 30 to 730 days |
| How far ahead an experience page lists closed dates and changes | 90 days | 14 to 365 days |

**Guests and AI assistants read these numbers.** The booking terms and the Book screen say the hold time; the API's description and the MCP tools say the hold, the bookings one person may keep waiting, the group size and how far ahead. A new hold time is a new version of the booking terms: a guest with the Book screen open is asked to read them again before booking. Departures and closed dates can't be set further ahead than people can book.

**Group size and Today** (#674, D295), on the same page: the platform's, which each host follows until its owner sets its own in Settings → Booking rules ([17 Bookings](17-bookings.md#booking-rules)).

| Setting | Default | Range |
| --- | --- | --- |
| Groups larger than this ask for a quote | 10 | 2 to 100 |
| A quote request shows as late after | 24 hours | 1 to 168 hours |
| Balances show on Today this long before they fall due | 7 days | 1 to 30 days |

A day's price on the site and in the API says its own host's group size; the API's description gives the platform's as the usual one.

**Partner answers** (#658, D271), on the same page: the platform's window for a partner to answer an ask, D8's by default (from 07:00 until 20:00, 4 hours in the day, otherwise by 10:00 the next morning; from 05:00 to 12:00, until 16:00 to 23:00, 1 to 12 hours, by 07:00 to 14:00). Each host follows it until its owner sets its own in Settings → Booking rules ([17 Bookings](17-bookings.md#booking-rules)), and a host may give one partner its own hours on the partner's page (#677, D280). The booking terms quote the platform's as the usual window, so a change here is a new version of the terms; a host's own isn't.

**Percents agreed with partners** (#1084), on the same page: how far a commission (0% to 100%), a product's markup (0% to 300%) and what a partner keeps when a guest cancels (100% at most) can go, and the markup a new product starts with (15%). Whole percents only: 12.5% is refused, and the page says to use 12% or 13%. A change moves no price and no agreement. What was agreed before stays as it is, even outside the new bounds, until someone changes it.

**Partners' days and times** (#745, D325), on the same page: whether partners change the days and start times of what they supply themselves, with the host told (the default), or only the host does. Each host follows it until its owner sets its own. Partners can close a date either way.

**Airbnb, Booking.com and other channels** (#65, D316), on the same page: how often each stay's channel calendars are read, how many of the nearest nights are kept off the channels, and when a host is told one has stopped ([17 Channel calendars](17-bookings.md#channel-calendars)). Each host follows these until its owner sets its own.

**Ratings from guests** (#742, D334), on the same page. A change applies at once to every product's page, the lists, partners' pages and the public API. The day How was it? opens on the booking page, and whether it does, is **Ask guests how it was** in System → Reminders. It never opens after a funeral weekend.

| Setting | Default | Range |
| --- | --- | --- |
| Ratings a product needs before guests see them (its page, the lists, its partner's page and the public API) | 5 | 3 to 50 |
| New ratings before those figures move, all at once (stars changed since move with them) | 3 | 3 to 10 |
| A guest can rate a trip for | 30 days | 7 to 60 days |
| …and for at least this long after **How was it?** goes | 7 days | 3 to 14 days |
| Guests' words on a product's page, at most | 6 | 0 to 12 |

**Companies and credit** (#663, D273): the bounds of what each company and team trip can be given.

| Setting | Default | Range |
| --- | --- | --- |
| A company's team allowance, and a team trip's budget, from … up to | GH₵1 to GH₵1,000,000 | from GH₵1 to GH₵1,000; up to GH₵1,000 to GH₵10,000,000 |
| A rate card runs at most | 12 months (to the day before the same date a year on) | 1 to 24 months |
| Credit's longest terms, after the trip | 60 days | 7 to 120 days |
| A credit limit from … up to | GH₵1 to GH₵1,000,000 | from GH₵1 to GH₵10,000; up to GH₵1,000 to GH₵10,000,000 |
| When a booking on credit is cancelled (#632, D287) | Finance invoices the charge and pays transfers back by hand | by hand, or the app invoices the charge and lists what to pay back by bank |
| On one settled by hand, the tick that puts the partners' and host's shares of a charge paid by bank on the payout list starts (#921, D394) | On | on, or off |

A change applies to new amounts and dates: a new company or allowance, a rate card's new dates, a company link with no card, new credit terms, a team budget's new amount. What was granted keeps what it has, even outside the new bounds, through other changes: a company's details can change with its allowance as it is, a card's prices and note with its dates as they are, and organisers can save their budget again unchanged. A trip linked to a company takes the company's allowance as granted. Raise a bound only when a company asks for more: credit is 82Brands' own money until the company pays, and raising the bound grants nothing by itself; you still set each company's terms. On long credit, the invoice's pay link works until 60 days after the due day (System → Guests and data sets the 60). The company page's hints and refusals say the numbers in force. The last setting applies to bookings cancelled from then on ([31 Credit](31-companies-and-invoices.md#credit)): agree the invoice's words and taxes with Finance and the accountant before the app sends one.

**Refunds** (#981, #1062), last on the page.

| Setting | Default | Choices |
| --- | --- | --- |
| A refund made by hand starts as ([3 Refund](03-payments-console.md#3-refund)) | A goodwill: never asked for again | a goodwill, or for a cheaper day |
| A refund under GH₵1, which Paystack doesn't send | Rounded up to GH₵1, and it goes by itself | rounded up, or listed in System → Payments, card 8, for a person to pay by mobile money |

Refunds that start after the change follow it.

## Launch terms, Paystack's fee and transfers

Two more groups of numbers (#659, D272), each defaulting to how it was built, saved with two-step sign-in, a reason and a history like the others:

- **System → Themes → Launch cancellation terms:** what a guest gets back when neither the stop nor the occasion has terms of its own. By default a full refund 14 days or more before, half from 7 to 13 days, nothing closer (D9). Each step's days (1 to 90; 0 to 89) and share (0 to 100%) can change, but never so that a guest gets back more than partners' default terms let us recover, nor more for cancelling later; closer than the second step, nothing comes back. The booking terms, every experience page, its questions and Help say them, so a change is a new version of the terms. A booking keeps the launch terms it was made under.
- **System → Payments → Paystack fees and transfers:** Paystack's fee in Ghana (1.95%, Paystack's published price; 0 to 5%) and the largest payout **Pay now** sends as one transfer (GH₵20,000; GH₵100 to GH₵50,000, Paystack's own limit). **The fee changes guest prices:** it is grossed into each net-rate product's price when that price is next changed, or when you tick **Work the guest price out again** on the product (a commission product's price is the partner's and doesn't move). Margins, rate-card floors and affiliate shares count the fee from the moment it changes, so set it on the day Paystack's own price changes; the monthly totals use each month's own fee.

- **System → Payments → Partner payouts** (#67, D290): whether partners are paid **their share at checkout** (off by default; [18 Partners paid at checkout](18-payouts.md#partners-paid-at-checkout)), and how long an account a partner changed itself waits before it is paid (24 hours; 0 to 168). Both do nothing while `NUXT_PAYOUTS_ENABLED` is `false`. A change applies to checkouts started and accounts changed after it.

### Shared plans and Memories

Below the split payment's settings, **System → Groups and split payment** has two more cards (#662, D276), saved like the others (two-step sign-in, a reason, the version you opened, a history):

| Card | Setting | Default | Range |
| --- | --- | --- | --- |
| Shared plans | People who may join one plan | 200 | 10 to 200; people already in stay |
| | People a plan's list can name | 200 | 10 to 200 (a day is priced for up to 200) |
| | A surprise's stop opens before it starts | 30 minutes | 0 to 240 minutes |
| | Who can join a new plan, to begin with (#1130) | Anyone with the link | or Ask to join; its organiser can pick the other |
| | People who may wait to be let in to one plan | 30 | 5 to 200 |
| | The organisers are messaged about requests at most once in | 60 minutes | 5 to 1,440 |
| | Plans one phone number may be waiting on at once | 5 | 1 to 20 |
| | Requests this close together go as one message | 5 minutes | 1 to 120 minutes |
| | A no keeps the person's first name for | 14 days | 1 to 60 days; the no itself lasts as long as the plan |
| Memories | Photos and clips one person may add; an album holds; a photographer's set holds | 60; 300; 200 | 10 to 500; 50 to 2,000; 20 to 1,000 |
| | A clip's length; a photo as sent; a clip as sent | 30 seconds; 10 MB; 40 MB | 10 to 120 seconds; 2 to 25 MB; 10 to 50 MB (the file store's upload limit) |
| | The guest of honour's invite works for | 7 days | 1 to 30 days |

**An album keeps the limits it had when its first photo or clip came**, so raising or lowering them changes only albums that start after. Photos and clips cost storage until the album ends. A list already longer than a lowered limit keeps its names; only adding stops.

## Weather changes

**System → Weather** sets the calls a weather change runs on (#651, D268): when an outdoor stop's forecast crosses its line, the guest can move it to the next day or swap it for an indoor stop ([08 The weather](08-guest-site.md#the-weather)). The defaults are how it was built. Saving needs two-step sign-in and a reason, says what changes before it saves, and is refused if someone else saved since you opened the page. A change already asked keeps the rules it was asked under; new asks follow the new ones within 15 seconds. The page keeps the history of changes, with who and why.

| Setting | Default | Range |
| --- | --- | --- |
| A payment after the deadline, or a second one for the same change | Refund it in full by itself | Refund by itself, or raise it for the host to refund |
| Groups paying in shares | Not offered: ask a person | Not offered; offered, with the organiser paying what is more; or offered, with each paying their part by their share (#642, D288) |
| Time to pay a dearer change after the last yes | 24 hours | 1 to 72 hours |
| …but never later than this before the stop | 2 hours | 0 to 24 hours |
| What a swap gives back for the dropped stop | Its own terms on the day | Its own terms, always in full (the host bears it), or a set percentage (0 to 100%) |
| Indoor swaps offered | 3 | 0 (off) to 5 |
| Times a stop can move to the next day | 1 | 0 (off) to 2 |

**Groups paying in shares:** when each pays their part, the change goes ahead only once every part is in. If one is missing at the deadline, nothing changes and every part goes back by itself. A cheaper change always gives each payer back their own part, whichever you choose.

**Raise it for the host:** the payment isn't refunded by itself. Josh is told (money attention), the host's owners and admins are emailed once, and the booking's **Weather changes** card shows it with **Refund GH₵…** (two-step sign-in, in full, once). **The dropped partner** is paid what its own terms keep whatever the guest gets back, so more back than the terms give comes out of the host's share. The weather lines themselves (rain and wind) are set on each product in the catalogue.

## Reminders and alerts

**System → Reminders** sets when reminders and alerts go out, and what a guest's trip on the day counts as late, near and over (#660, D274). The defaults are how they were built. Saving needs two-step sign-in and a reason, says what changes before it saves, and is refused if someone else saved since you opened the page. A change applies from the next run (within 15 seconds): a reminder already sent stays sent, and nothing is kept on a booking. The page keeps the history of changes, with who and why.

| Setting | Default | Range |
| --- | --- | --- |
| Push reminders: days before the trip and a balance's day | 2 days | 1 to 7 days |
| Push reminders go from, and until before (Ghana time) | 08:00 and 20:00 | from 06:00 to 10:00; until 18:00 to 22:00, on the hour |
| A split payer's last reminder, before the deadline | 3 hours | 1 to 12 hours |
| …at least this long after their first | 60 minutes | 15 to 180 minutes |
| A split payer is reminded of the rest of their share, before the balance date | 7 days | 3 to 14 days |
| …and once more | 1 day | 1 or 2 days |
| An organiser can remind one payer once in | 6 hours | 1 to 24 hours |
| A partner's check counts as running out | 30 days | 7 to 90 days |
| A check that ran out is still emailed up to | 3 days late | 1 to 7 days |
| An occasion's missing bundle item is emailed again after | 3 days | 1 to 14 days |
| A company with a booking on credit is reminded, before the due day | 7 days | 0 (never) to 30 days |
| …and after the due day | 1 day | 0 (never) to 14 days |
| …from this time of day (Ghana time) | 08:00 | 00:00 to 12:00, on the hour |
| …the one after the due day still up to this many days late | 3 days | 1 to 7 days |
| A pick-up shows as late after | 15 minutes | 5 to 60 minutes |
| A phone this close to the meeting place has arrived | 300 metres | 100 to 2,000 metres |
| The day ends this long after the last stop starts | 3 hours | 1 to 12 hours |
| Guests see their driver's own number | Off | Off, or On, when known: the name, number and car on the booking page on the day and in the morning message, else the partner's number |

Guests see the new values where pages say them: the booking page's **Remind me on this phone**, the group page's line about reminders, and the reminders themselves. A partner's check counts as running out on Home, Partners and the product page with the same days as the email.

## The planner

**System → Planner** sets the rules the planner shapes a guest's day with (#661, D275), in six cards. The defaults are how it was built. Saving works as for reminders: two-step sign-in, a reason, the version you opened, and a history. Plans, quotes and the near-you pages follow a change within a minute; a booking keeps the day it was made with, so its trip card and the trip on the day never move under the guest. The products' list in the planner keeps an airport pick-up's defaults for up to ten minutes.

| Card | Setting | Default | Range |
| --- | --- | --- | --- |
| The planner's day | Accra to Senchi by road, each way: only for a day with nothing on the map | 90 minutes | 30 to 240 minutes |
| | A transfer from Accra picks up at; drives back no earlier than; home after this is late | 07:00; 17:00; 21:00 | 05:00 to 10:00; 14:00 to 20:00; 19:00 to 23:00 |
| | A day with no pick-up starts at; later days start at; a free day runs until | 09:00; 09:00; 18:00 | 07:00 to 11:00; 07:00 to 11:00; 15:00 to 21:00 |
| | Check-in from; check-out | 14:00; 11:00 | 12:00 to 17:00; 09:00 to 13:00 |
| | Lunch from, and its last start; dinner from | 12:00, 15:30; 18:30 | 11:00 to 14:00, 13:30 to 17:00; 17:00 to 20:30 |
| | After a flight, a stop past this is in the night; a flight with no time yet at | 22:00; 12:00 | 20:00 to 23:45; 06:00 to 21:00 |
| | Free time shows from; between stops | 45 minutes; 15 minutes | 15 to 180; 0 to 60 minutes |
| | An experience's, meal's and day pass's length when the product has none | 120, 75, 300 minutes | 15 to 600 minutes each |
| Travel estimates | Road over the straight line; speed; minutes to get going | 130%; 70 km/h; 10 minutes | 100 to 200%; 20 to 100 km/h; 0 to 60 minutes |
| | Name a guest's spot by a town within; say how far out from; counts as Accra within (#889) | 25 km; 5 km; 15 km | 5 to 60; 1 to 30; 5 to 40 km |
| | A stay is near a place within: how far the Stays door looks around the place a guest chose (#1270) | 120 minutes | 30 to 360 minutes |
| Finding places and roads | Who finds the place a guest types and works out the road (#1270) | Our own list of towns and the straight line | or OpenStreetMap, Mapbox or Google |
| Airport pick-ups and drop-offs | From landing to the car leaving; big bags a car (when the product doesn't say) | 45 minutes; 4 | 15 to 120 minutes; 1 to 10 |
| | At the airport before the flight home (when the product doesn't say) | 180 minutes | 60 to 360 minutes |
| | Flights that can share cars land within (#737; 0 never offers it) | 60 minutes | 0 to 180 minutes |
| | Flights one pick-up or drop-off takes; big bags on one flight | 8; 40 | 1 to 20; 1 to 100 |
| Ideas | Cards in the keep-or-skip deck | 10 | 3 to 12 (a day is priced with up to 12 stops) |

The day each occasion's plans start on is the occasion's own, in **System → Themes → Edit → Status → Plans start on** ([7 Themes](07-themes.md)).
| Treasure trails | A treasure opens within | 25 metres | 10 to 100 metres |
| Treasure trails | On a boat trip, a treasure opens within | 300 metres | 50 to 2,000 metres |
| Treasure trails | Treasures show from (on a boat trip, at least twice as far as they open) | 400 metres | 50 to 2,000 metres |
| Treasure trails | The camera closes near water within | 30 metres | 20 to 200 metres |
| Treasure trails | Walking faster than this closes the view | 2 km/h | 1 to 4 km/h |
| Treasure trails | A shared clip's length | 20 seconds | 10 to 30 seconds |
| Treasure trails | Treasures on one trail | 12 | 3 to 30 |
| The app on the home screen | Show the card that offers it (#980) | Once booked, and on a plan they come back to | or once booked only, or never |
| | After Not now, offer it again after | 0 days (not again) | 0 to 365 days |
| Go hunts | Between a team's finds | 10 minutes | 2 to 30 minutes |
| Go hunts | People in a team, at most | 4 | 2 to 10 |
| Go hunts | People one marshal looks after | 6 | 2 to 15 |
| Go hunts | Ends before sunset by at least | 60 minutes | 30 to 180 minutes |
| Go hunts | The longest a hunt runs | 3 hours | 1 to 6 hours |
| People around | People around ([40](40-people-around.md)) | Off | On or off; the live site also needs the lawyer's yes, below |
| People around | The lawyer has said yes | Not yet | To the 18-and-over dialog, the chat and the privacy notice |
| People around | Message guests | Yes | When someone asks for a seat at their table, and when they get a yes |
| People around | Others can see a guest from | 3 days before | 0 to 14 days |
| People around | Things a guest can be up for, at most | 3 | 1 to 5 |
| People around | A number shows from this many people | 3 | 3 to 20 |
| People around | Seats a guest can offer at a table, at most | 4 | 1 to 10 |
| People around | Tables a guest can have open at once | 2 | 1 to 5 |
| People around | Seats a guest can be waiting to hear about at once | 3 | 1 to 10 |
| People around | Their name, tables and chats are cleared after the trip by | 30 days | 7 to 90 days |

### Finding places and roads

With our own list, a guest can type any of about 130 towns, and times by road are an estimate. A map company also finds landmarks, hotels and addresses, and knows the real road.

- **A page already open** keeps to our own list until it is loaded again.
- **Before you choose one,** its key has to be in Railway. With no key our own list goes on answering, and the line under the card says so.
- **If it is slow or down,** our own list answers. Guests see nothing wrong.
- **What it may cost** is rule R39 in [System → Rules](71-rules.md): 10,000 look-ups a month to start. One search is about eight: a few while the guest types, one for the place, and one for each different place on Home. Coming back to Home with a place remembered costs its roads again. At the limit our own list answers until the next month. One address can use 500 a day.
- **What the company hears:** the words the guest types, which place they choose, and the start of the road to about a kilometre, never who asked. That start can be where **Near me** or the map put them, once the page has told them so. A guest who tapped Near me before you chose the company keeps our estimate until they tap it again. The privacy notice names the company by itself, as a new version of the notice.
- What each company finds in Ghana and costs is compared in `docs/code/79-places.md`.

Times are chosen in quarter hours. A plan never starts sooner than three days from today, whatever the day.

## Setting up Google sign-in

1. [Google Cloud Console](https://console.cloud.google.com/) → choose or create a project → **APIs & Services → OAuth consent screen**: External; app name; support email; add your domain.
2. **Credentials → Create credentials → OAuth client ID** → Web application.
3. **Authorised redirect URI:** `https://senchi-experiences-production.up.railway.app/api/auth/callback/google` (and later the brand domain's equivalent).
4. Copy the client ID and secret into Railway as `NUXT_GOOGLE_CLIENT_ID` and `NUXT_GOOGLE_CLIENT_SECRET`.
5. After the restart, `/signin` shows **Continue with Google**.
