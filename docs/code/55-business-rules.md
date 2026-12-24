# 55 Business rules

Every number or choice the business could want different (D267, #650), where it lives today, and where it is going. A business rule is an amount, percentage, time window or deadline, limit, who pays or bears a cost, what happens to late money, or which guests a feature is offered to. Each one becomes a setting with today's value as its default, bounds checked on the server, saved with two-step sign-in, a reason and the version read, audited, shown beside the rule it changes and applied forward only. The pattern: `layers/shared/shared/utils/ruleSettings.ts` (a group of fields with defaults and bounds), `server/utils/ruleSettings.ts` and `GET`/`PUT /api/admin/rules/:group` (stored as the platform setting `rules.<group>`), `<AdminRuleSettings group="…">` on the page (D268). Groups are registered in `server/utils/ruleGroups.ts`.

**The guard** (`tests/unit/docs/business-rules.test.ts`, with `scripts/lib/rule-numbers.mjs`): every UPPER_CASE constant in `server/` and each layer's `server/` and `shared/` that holds a number must have a row here naming it and its file, and no file may write more spans of time inline (`24 * HOUR`, `10 * 60_000`, `interval '3 days'`) than section 5 allows. A new rule fails it: make it a setting (D267), or, if it is a fixed guarantee or technical, add its row with why. A rule that moves to a setting keeps its row, with the group it moved to.

Owner: **platform** is a System setting (82Brands); **host** means each host should choose it for its own bookings (a host setting, platform default until the host's Settings has the group). A host group (`hostOwned`, #658) is saved per host as `rules.<group>@<organisation id>` through `GET`/`PUT`/`DELETE /api/host/:slug/rules/:group` (members read; the owner or a sys-admin changes it with two-step sign-in) and shown with `<AdminRuleSettings group="…" :host="slug">` in the host's Settings → Booking rules. Batches are the pull requests under #650, in order: 1 Weather (#651, done), 5 Reminders and alerts (#660, done), 6 Planner (#661, done), 7 Groups and memories (#662, done), 10 Concierge (#665, done), 2 Booking (#657, done), 3 Partner answers (#658, done), 4 Terms and fees (#659, done), 8 Companies (#663, done), 9 Retention (#664, done).

A group's review before a save says what follows a change: "New bookings and asks follow them; earlier ones keep theirs." unless the group's `appliesTo` says otherwise (#663: companies, cards, credit terms and budgets saved from now on). `reviewNote` adds a warning where a change reaches more than that (a price, the terms).

## 1. Already settings

| Rule | Where it lives | Setting | Decision |
| --- | --- | --- | --- |
| Bookings and holds: places held while the guest pays (15 minutes), bookings waiting per phone or email on one stop (3), how far ahead people can book (548 days), how far ahead departures are made (120 days), how far ahead an experience page lists closed dates (90 days) | `layers/booking/shared/utils/bookingRules.ts` `BOOKING_DEFAULTS`, `BOOKING_RULES` | System → Bookings (`rules.booking`) | D270 |
| Group size and Today: groups larger than this ask for a quote (10), a quote request late after (24 hours), balances shown before they fall due (7 days) | `layers/booking/shared/utils/hostBookingRules.ts` `HOST_BOOKING_DEFAULTS`, `HOST_BOOKING_RULES` | System → Bookings (`rules.host-bookings`), and each host's own in Settings → Booking rules (`rules.host-bookings@<host>`): a host rule | D270, D295 (#674) |
| Partner answers: from 07:00 until 20:00, 4 hours in the day, otherwise by 10:00 the next morning (D8) | `layers/booking/shared/utils/partnerAnswerRules.ts` `PARTNER_ANSWER_DEFAULTS`, `PARTNER_ANSWER_RULES` | System → Bookings (`rules.partner-answers`), and each host's own in Settings → Booking rules (`rules.partner-answers@<host>`): a host rule | D271 |
| One partner's own time to answer (1 to 12 hours; none by default, so the host's window) | `partnership.answer_hours`, bounds from `layers/booking/shared/utils/partnerAnswerRules.ts` `PARTNER_HOURS_MIN`, `PARTNER_HOURS_MAX` | Catalogue → Partners → the partner → Time to answer: the host's owner, as a host rule | D280 (#677) |
| Launch cancellation terms: a full refund 14 days or more before, half 7 to 13, none under 7, when neither the stop nor the occasion has its own; a booking keeps them (`booking.launch_terms`) | `layers/booking/shared/utils/termsFeesRules.ts` `LAUNCH_TERMS_DEFAULTS`, `LAUNCH_TERMS_RULES`; `layers/catalogue/shared/utils/cancellation.ts` `LAUNCH_TERMS` (as built: a booking made before the setting) | System → Themes (`rules.launch-terms`) | D9, D272 |
| Paystack's fee in Ghana (1.95%), grossed into net-rate prices when a product is saved and counted in margins, floors, affiliate shares and the monthly totals; the largest payout Pay now sends as one transfer (GH₵20,000) | `layers/booking/shared/utils/termsFeesRules.ts` `PAYSTACK_DEFAULTS`, `PAYSTACK_RULES`; `layers/catalogue/shared/utils/pricing.ts` `PAYSTACK_FEE_GH` (the default the pure functions take) | System → Payments (`rules.paystack`) | D12, D272 |
| Partner payouts: paying partners their share at checkout (off), and the wait before an account a partner changed is paid (24 hours) | `layers/booking/shared/utils/partnerPayoutRules.ts` `PARTNER_PAYOUT_DEFAULTS`, `PARTNER_PAYOUT_RULES` | System → Payments (`rules.partner-payouts`); nothing happens while `NUXT_PAYOUTS_ENABLED` is off | D290 |
| A visit is credited to where it came from for (30 days): the first value of affiliates' link window, which the guest site reads | `layers/booking/shared/utils/cameFrom.ts` `CAME_FROM_DAYS` | System → Gift cards and codes (`affiliate.linkDays`) | D171, D270 |
| Companies and credit: a company's allowance and a team trip's budget from GH₵1 to GH₵1,000,000, a rate card for 12 months at most (to the day before), credit's terms up to 60 days after the trip and limits from GH₵1 to GH₵1,000,000. When a booking on credit is cancelled: settled by hand, or the app invoices the charge (by hand; D287). Bounds of what each record is given: a change applies to the next save, never to one already granted. Each can be raised to GH₵10,000,000, 24 months and 120 days (D289): the database's checks on `corporate_account` and `rate_card` hold those (`COMPANY_LIMITS`, a fixed guarantee, also what a record already granted is kept inside) | `layers/booking/shared/utils/companyRules.ts` `COMPANY_DEFAULTS`, `COMPANY_LIMITS`, `COMPANY_RULES` | System → Bookings (`rules.companies`) | D253, D254, D273, D289 |
| The weather change's calls: late payments, groups paying in shares and who pays what is more (not offered; D288), time to pay, hours before the stop, swap refund, swaps offered, next-day moves | `layers/booking/shared/utils/weatherRules.ts` `WEATHER_RULES` | System → Weather (`rules.weather`) | D268 |
| Split payment: time to pay, deadline before the trip, least time to offer a split, smallest share, group booking hold | `layers/booking/shared/utils/split.ts` `SPLIT_DEFAULTS`, `SPLIT_BOUNDS`, `SPLIT_HOURS`, `SPLIT_LEAD_HOURS`, `SPLIT_MIN_MINUTES`, `SPLIT_MIN_PESEWAS` | System → Groups and split payment (`groups.split`) | D191 |
| Gift cards (amounts, validity, refund and extend windows, tries, alerts), referrals (offs, rewards, yearly cap) and affiliates (share, link days, smallest payout GH₵50) | `layers/booking/shared/utils/codes.ts` `DEFAULT_CODE_SETTINGS` | System → Gift cards and codes → Settings | D170, D171 |
| Taxes and withholding: rates, items, what guests see, gift cards' tax point, thresholds | `layers/catalogue/shared/utils/tax.ts` `DEFAULT_TAX_SETTINGS` | System → Taxes | D215, D216 |
| The concierge's monthly cap, alert percent and model rates | `layers/concierge/shared/utils/concierge.ts` `CONCIERGE_DEFAULTS`, `BOUNDS` | System → Concierge | D251 |
| Ask Help's monthly cap (GH₵100), email at (80%), questions a person a day (20), and who gets it (testers on, hosts and partners off; guests stay off, D239) | `layers/manual/shared/utils/askHelp.ts` `ASK_HELP_DEFAULTS`; `layers/manual/shared/utils/askHelpRules.ts` `ASK_HELP_RULES` | System → Concierge, Ask Help (`rules.ask_help`; was `help.ask`) | D269, D278 (#670) |
| Testers' pay: rate, bonus, caps, hours | `layers/testlab/shared/utils/labPay.ts` `DEFAULT_LAB_PAY` | System → Test Lab | D64 |
| The stay suggestions' points | `layers/catalogue/shared/utils/staySuggest.ts` `DEFAULT_WEIGHTS` | System → Suggestions (`stay_suggest.weights`) | #216 |
| A partner's cancellation scale (what the partner keeps, by days before) | `server/database/schema/organization.ts` `D9_SCALE` (the default for a new partner); `layers/booking/shared/utils/payouts.ts` `D9_PARTNER_SCALE` (the payout list's fallback for a partner with none) | Each partner's terms (Organisations) | D9 |
| Each occasion's deposit, balance days and refund tiers | `policy_preset`, chosen per theme | System → Themes | D9, D35 |
| Markup on a partner's net rate (15% by default), notice hours, daily instant allotment, weather lines (rain, wind) | `product.markup_percent`, `notice_hours`, `daily_instant_allotment`, `weather_rain_mm`, `weather_wind_kmh` | Each product (Catalogue) | D35, D8, D181 |
| Credit terms and limit for one company; a company's team allowance | `corporate_account` | Companies | D254, #103 |
| Push reminders: days before the trip and a balance's day (2), and the hours they go (08:00 to before 20:00); a split payer's last reminder before the deadline (3 hours), at least this long after their first (60 minutes), an organiser's Remind once in (6 hours); a partner's check counts as running out (30 days) and is still emailed up to (3 days) late; an occasion's missing bundle item emailed again after (3 days); a company with a booking on credit reminded before its due day (7 days) and after it (1 day), from 08:00, up to 3 days late (D286, #633) | `layers/booking/shared/utils/reminderRules.ts` `REMINDER_RULES` | System → Reminders (`rules.reminders`); owner platform | D274 (#660) |
| The trip on the day: a pick-up is late after (15 minutes), a phone near the meeting place within (300 metres), the day ends after the last stop starts (3 hours) | `layers/booking/shared/utils/liveDayRules.ts` `LIVE_DAY_RULES` | System → Reminders (`rules.live_day`); owner host for late and near (platform default until the host's Settings has the group), platform for the end | D274 (#660) |
| The planner's day: drive from Accra (90 minutes), pick-up 07:00, back no earlier than 17:00, home late after 21:00, a day with no pick-up from 09:00, later days from 09:00, a free day until 18:00, check-in from 14:00, check-out 11:00, lunch 12:00 to a last start of 15:30, dinner from 18:30, too late after a flight 22:00, a flight with no time at 12:00, free time shown from 45 minutes, 15 minutes between stops, and an experience's, meal's and day pass's length (120, 75, 300 minutes) | `layers/catalogue/shared/utils/plannerDefaults.ts` `DAY_DEFAULTS`; `layers/catalogue/shared/utils/plannerRules.ts` `DAY_RULES` | System → Planner (`rules.planner_day`); owner platform, check-out host; a booking keeps its own (`booking.rules`) | D275 (#661) |
| Travel estimates: road over the straight line (130%), speed (60 km/h), minutes to get going (10) | `layers/catalogue/shared/utils/plannerDefaults.ts` `ROAD_DEFAULTS`; `layers/catalogue/shared/utils/plannerRules.ts` `ROAD_RULES` | System → Planner (`rules.near_you`); owner platform; kept on a booking | D275 (#661) |
| Airport pick-ups and drop-offs: wait from landing (45 minutes), time at the airport before the flight home (180 minutes, #644) and big bags a car (4) when the product doesn't say; flights one takes (8) and big bags on a flight (40) | `layers/catalogue/shared/utils/plannerDefaults.ts` `PICKUP_DEFAULTS`; `layers/catalogue/shared/utils/plannerRules.ts` `PICKUP_RULES` | System → Planner (`rules.airport_pickup`); owner host (platform default until the host's Settings has the group; each product's own wait, time before the flight and bags already); the wait and the time before the flight are kept on a booking | D275 (#661) |
| Cards in the keep-or-skip deck (10) | `layers/catalogue/shared/utils/plannerDefaults.ts` `DECK_DEFAULTS`; `layers/catalogue/shared/utils/plannerRules.ts` `DECK_RULES` | System → Planner (`rules.planner`); owner platform | D275 (#661) |
| The weekday an occasion's plans start on when the guest hasn't chosen (business trip Tuesday, romantic and funeral weekends Friday, the rest Saturday; any weekday, three or more days ahead) | `theme.start_day`; `layers/themes/shared/utils/startDay.ts` `DEFAULT_START_DAY` (a new occasion's) | Each occasion (System → Themes → Status, **Plans start on**); owner platform; drafted, reviewed and published as the rest of the occasion | D187, D294 (#679) |
| An album's limits: photos and clips one person may add (60), an album holds (300), a photographer's set holds (200); a clip's length (30 seconds); a photo and a clip as sent (10 and 40 MB); the guest of honour's invite (7 days) | `layers/memories/shared/utils/memoryLimits.ts` `MEMORY_DEFAULTS`; `layers/memories/shared/utils/memoryRules.ts` `MEMORY_RULES` | System → Groups and split payment (`rules.memories`); owner platform; an album keeps its own from its first item (`group_plan.memory_rules`) | D276 (#662) |
| Shared plans: people a plan's list names (200); a surprise's stop opens before it starts (30 minutes) | `layers/groups/shared/utils/groupRules.ts` `GROUP_RULES` | System → Groups and split payment (`rules.groups`); owner platform | D276 (#662) |
| The concierge's limits: messages in a conversation (20), new conversations a phone (5) and an address (30) a day, model calls a message (6), a message's and a reply's characters (500, 1,200), tokens a call (500), seconds before the planner answers (20), days one availability look covers (14) | `layers/concierge/shared/utils/conciergeRules.ts` `CONCIERGE_LIMIT_RULES`, from `layers/concierge/shared/utils/concierge.ts` `CONCIERGE_LIMITS` (the values as built, which the blind model test runs on) and `CONCIERGE_TOOLS` (`conciergeTools()` with the days) | System → Concierge (`rules.concierge_limits`), beside the cap; owner platform | D277 (#665) |
| How long data is kept: guests' names, phones and emails after their last trip or sign-up, and gift cards' contacts after the use-by date (24 months); albums (13 months); a shared plan's people (60 days); a booking's link and trip card after the trip (60 days), a link at least (14 days); the AI helper's conversations (30 days); testers' screenshots unused (2 days) and reviewed (60 days). Forward only both ways, from the settings' history; the privacy notice reads them and a change is a new version of it | `layers/booking/shared/utils/retentionRules.ts` `RETENTION_DEFAULTS`, `RETENTION_RULES` | System → Guests and data (`rules.retention`); owner platform | D282 (#664) |

## 2. Rules still in code: to become settings

| Rule | Today | Where it lives | Owner | Sensible bounds | Batch |
| --- | --- | --- | --- | --- | --- |
| People who may join one shared plan (members, not the list) | 200 | inline in `layers/groups/server/api/groups/[code]/join.post.ts` | platform | 10 to 200 (a day is priced for 200) | later (#650) |

## 3. Fixed guarantees: stay code (D193, D267)

They keep money, guests' data or the law safe, so no setting may switch them off.

| Guarantee | Where it lives | Why it is fixed |
| --- | --- | --- |
| The browser never marks anything paid; amounts come from the server; money moves need two-step sign-in; messages go through the outbox; no guest contact in logs | `tests/unit/platform/browser-never-paid.test.ts`, `guestPricePesewas()`, `requireTwoStep()`, `server/utils/outbox.ts` | CLAUDE.md, Critical rules |
| One recorded bank transfer or payback is at most GH₵1,000,000; a larger one is recorded in parts | `layers/booking/shared/utils/credit.ts` `BANK_ENTRY_MAX_PESEWAS` | the database's check on `bank_transfer` (D289) |
| A Paystack checkout link is reused for 30 minutes, not opened twice | `layers/booking/server/utils/startCheckout.ts` `CHECKOUT_REUSE_MINUTES` | stops a guest paying twice for one charge |
| A sign-in code for a shared plan lasts 10 minutes and allows 5 tries | `layers/groups/server/utils/groupData.ts` `CODE_MINUTES`, `CODE_TRIES` | security |
| A quote, booking or invoice is sent again at most once in 2 or 10 minutes; at most 6 phones per booking and 3 per album member get reminders; a member's album keys | `layers/booking/server/utils/bookingMessages.ts` `RESEND_GAP_MINUTES`; `layers/booking/shared/utils/corporate.ts` `INVOICE_RESEND_MINUTES`; `layers/booking/server/api/bookings/[code]/push.post.ts` `PHONES_PER_BOOKING`; `layers/memories/server/api/memories/[code]/remind.post.ts` `PHONES_PER_MEMBER`; `layers/memories/server/utils/memoryData.ts` `MEMBER_MAX_KEYS` | stops messages being used to spam people |
| A driver sees the guest's contact only from 2 hours before to 2 hours after the pick-up | `layers/booking/shared/utils/liveDay.ts` `CONTACT_BEFORE_MS`, `CONTACT_AFTER_MS` | guests' data (D205) |
| A consent token lasts 8 days; a consent time may be at most 5 minutes ahead or 24 hours behind | `layers/themes/server/utils/consentToken.ts` `CONSENT_TOKEN_DAYS`; inline in `layers/themes/server/utils/consentToken.ts`, `layers/themes/server/utils/consentTime.ts` | the record of consent the law asks for |
| Interest sign-ups: 5 an address in 10 minutes | inline in `layers/themes/server/api/interest/index.post.ts` | abuse |
| A business applying to sell keeps at most 10 files until 82Brands approves it; its answer to what it sells has at least 40 characters | `layers/shared/shared/utils/orgApplication.ts` `APPLICANT_FILES_MAX`, `ABOUT_MIN` | abuse: anyone may sign up (D291) |
| A partner has at most 20 listings open at once and sends at most 10 an hour; what guests do has at least 40 characters | `layers/catalogue/shared/utils/partnerListing.ts` `LISTINGS_OPEN_MAX`, `LISTING_SENDS_AN_HOUR`, `LISTING_DESCRIPTION_MIN` | abuse; too few words to choose by (D292) |
| Whether an email or an address is free is answered 20 and 60 times a minute to one address | inline in `server/api/org/check-email.get.ts`, `server/api/org/check-slug.get.ts` | abuse (D291) |
| The concierge takes at most 10 messages a minute from one address | `layers/concierge/shared/utils/concierge.ts` `CONCIERGE_LIMITS` (`messagesPerMinute`) | abuse (D251, D277) |
| Ask Help takes at most 6 questions a minute from one person | `layers/manual/shared/utils/askHelp.ts` `ASK_HELP_LIMITS` (`perMinute`) | abuse, under the daily limit that is a setting (D269, D278) |
| Ask Help's questions and answers are kept 30 days, then deleted | `layers/manual/shared/utils/askHelp.ts` `ASK_HELP_LIMITS` (`keepDays`) | people's data: D269 fixed it with what is sent, and D282 left it fixed: staff's questions, not guests' data |
| A swap in a shared plan closes at least 10 minutes ahead | inline in `layers/groups/server/api/groups/[code]/act.post.ts` | a vote can't be closed before people see it |

## 4. Technical limits and units: not business rules

| Constant | Where it lives | What it is |
| --- | --- | --- |
| `HOUR`, `DAY`, `DAY_MS` | `layers/booking/server/utils/bookingLink.ts`, `layers/booking/shared/utils/partner.ts`, `layers/booking/shared/utils/split.ts`, `layers/booking/shared/utils/splitReminders.ts`, `layers/booking/shared/utils/weatherChange.ts`, `layers/catalogue/server/api/stays.get.ts`, `layers/catalogue/server/utils/planQuote.ts`, `layers/catalogue/server/utils/stayOptions.ts`, `layers/catalogue/shared/utils/planChat.ts`, `layers/catalogue/shared/utils/quote.ts`, `layers/catalogue/shared/utils/stayDates.ts` | units |
| `CEDI` | `layers/booking/shared/utils/codes.ts` | 100 pesewas |
| `SIGNATURES` | `layers/themes/shared/utils/signature.ts` | how the signature moments are drawn: sizes, places and starts in pixels and milliseconds (design, D297) |
| `ASK_HELP_LIMITS` (`questionChars`, `sections`, `sectionChars`, `totalChars`, `maxOutputTokens`, `answerChars`, `timeoutSeconds`) | `layers/manual/shared/utils/askHelp.ts` | the size and wait of one Ask Help call: a 300-character question, 5 manual sections of up to 4,000 characters and 12,000 in all, 700 tokens written, 2,000 characters of answer kept, 20 seconds. Fixed as how a call is built, not a business choice (D269); what Ask Help may spend is its cap, a setting (D278) |
| `GUESTS_MAX` | `layers/groups/shared/utils/groupRoster.ts` | the quote engine's largest group (`planRequest`): a shared plan's size never grows past it |
| `MB` | `layers/memories/shared/utils/memoryLimits.ts` | bytes in a megabyte |
| `LISTING_LIMITS`, `EMPTY_LISTING`, `DEFAULT_MARKUP` | `layers/catalogue/shared/utils/partnerListing.ts`, `layers/catalogue/server/utils/partnerListings.ts` | the longest answers a listing takes; an empty form (24 hours' notice, as the product column's default); the markup a new product starts with, the column's own default, which the host changes on the product |
| `APPLICATION_LIMITS`, `LOGO_MAX` | `layers/shared/shared/utils/orgApplication.ts`, `server/utils/orgApplications.ts` | the longest answers an application takes, and the longest logo address |
| `PAGE` | `layers/booking/server/utils/staffBookings.ts`, `layers/customers/server/utils/guestsQuery.ts` | rows a page |
| `CAME_LIMIT` | `layers/booking/server/utils/staffBookings.ts` | rows read for a report |
| `MAX` | `layers/booking/server/utils/guestData.ts`, `layers/testlab/server/api/lab/evidence/index.post.ts` | rows in a search; bytes in a tester's evidence |
| `MAX_BODY`, `RPC` | `layers/booking/server/routes/mcp.ts`, `layers/booking/server/mcp/protocol.ts` | the MCP protocol |
| `RETRY_MS`, `PAYMENT_EVENT_RETRIES` | `layers/booking/server/utils/lateAlerts.ts`, `layers/booking/server/utils/themeBundleAlerts.ts`, `layers/catalogue/server/utils/checkReminders.ts`, `layers/booking/server/utils/paymentJobs.ts`, `layers/booking/server/utils/companyReminders.ts` | retrying a failed send or notice |
| `REFERRAL_USES` | `layers/catalogue/server/utils/planQuote.ts` | "no limit" for a referral code in the quote engine |
| `WEATHER_DAYS_AHEAD` | `layers/booking/shared/utils/weather.ts` | how far MET Norway forecasts |
| `MAX_ROOMS_EACH`, `MAX_COMBOS` | `layers/catalogue/shared/utils/staySuggest.ts` | search size |
| `PDF_LINE`, `MARGIN`, `SIZE`, `LEAD` | `layers/booking/shared/utils/payouts.ts`, `server/utils/simplePdf.ts` | PDF layout |
| `ETA_CHOICES`, `UNDO_MS`, `BANDS`, `WORDS`, `WORST`, `MOTION`, `MUTED_INK_SHARE` | `layers/booking/shared/utils/liveDay.ts`, `layers/catalogue/shared/utils/planChat.ts`, `layers/catalogue/shared/utils/planChange.ts`, `layers/catalogue/shared/utils/quote.ts`, `layers/themes/shared/utils/motion.ts`, `layers/themes/shared/utils/themeSkin.ts` | screens, words and parsing |
| `NOTE_MAX`, `ROSTER_NOTE_MAX`, `SURPRISE_TEASE_MAX`, `SURPRISE_WEAR_MAX`, `SURPRISE_CLUE_MAX`, `MAX_NAME`, `MAX_MINUTES` | `layers/booking/shared/utils/notes.ts`, `layers/groups/shared/utils/groupRoster.ts`, `layers/groups/shared/utils/surprise.ts`, `layers/catalogue/shared/utils/savedLists.ts`, `layers/testlab/shared/utils/testPlanMd.ts` | text lengths |
| `MAX_LISTS`, `MAX_ITEMS`, `MAX_PHOTOS`, `ORG_FILE_MAX_BYTES`, `STAFF_PHOTO_MAX_BYTES`, `STAFF_PHOTO_EDGE` | `layers/catalogue/shared/utils/savedLists.ts`, `layers/catalogue/shared/utils/photos.ts`, `layers/files/shared/utils/orgFiles.ts`, `layers/files/shared/utils/staffPhoto.ts` | lists kept on a phone; a product's photos; a file's size; a profile photo as sent, and the square kept |
| `START_PLACES` | `layers/catalogue/shared/utils/nearYou.ts` | the places a guest can start from, with their positions: data, changed by pull request with the /near pages (D275) |
| `PHOTO_LONG_EDGE`, `SMALL_EDGE`, `SMALL_MAX_BYTES`, `QUEUE_MAX_DAYS`, `MEMORY_POLL_MS`, `GROUP_POLL_MS`, `CRC_TABLE`, `ZIP_PART_BYTES` | `layers/memories/shared/utils/memories.ts`, `layers/groups/shared/utils/groupPlan.ts`, `layers/memories/server/utils/zip.ts` | image sizes, offline queue, polling, downloads |

## 5. Spans of time written inline

The guard counts them per file; a file may not gain one. Rules among them are in section 2 or 3.

| File | Count | What |
| --- | --- | --- |
| `layers/booking/server/api/admin/platform/home.get.ts` | 1 | a report covers at most 400 days (technical) |
| `layers/booking/server/api/host/[slug]/home.get.ts` | 1 | the same |
| `layers/catalogue/server/api/host/[slug]/assistants.get.ts` | 1 | the same |
| `layers/booking/server/utils/cardTotals.ts` | 3 | months in a report (technical) |
| `layers/booking/server/utils/monthlyTotals.ts` | 2 | the same |
| `layers/booking/server/utils/groupTaps.ts` | 1 | the same (a double tap within 10 seconds counts once: technical, D293) |
| `layers/booking/server/utils/withheld.ts` | 3 | the same |
| `layers/booking/server/utils/giftCards.ts` | 1 | cards a buyer a day (the day of `cardsPerBuyerPerDay`, a setting) |
| `layers/booking/server/utils/referrals.ts` | 1 | rewards a year (the year of `referrerCapPerYear`, a setting) |
| `layers/booking/server/utils/lateAlerts.ts` | 1 | `RETRY_MS` (technical) |
| `layers/booking/server/utils/themeBundleAlerts.ts` | 1 | the same |
| `layers/catalogue/server/utils/checkReminders.ts` | 1 | the same |
| `layers/booking/server/utils/companyReminders.ts` | 1 | the same |
| `layers/booking/server/utils/liveTrip.ts` | 1 | an undo lasts 2 minutes (technical) |
| `layers/booking/server/utils/paymentJobs.ts` | 2 | a notice or refund retried after 2 and 10 minutes (technical) |
| `layers/booking/server/utils/payoutList.ts` | 2 | a transfer not found after 10 and 30 minutes (technical, Paystack) |
| `layers/booking/server/utils/splitCheckout.ts` | 2 | a partner's share for a guest's cancelled or swapped stop waits 8 days, one Monday list, before Josh is told it wasn't owed (technical, D290) |
| `layers/booking/server/utils/receipts.ts` | 1 | a stuck send retried after 10 minutes (technical) |
| `layers/booking/server/utils/splitReminders.ts` | 2 | a stuck send retried after 10 minutes; a refused round tried again for 6 hours (technical) |
| `layers/booking/server/utils/weatherChanges.ts` | 2 | a held place lasts 10 minutes while a change applies; told outcomes within 3 days (technical) |
| `layers/booking/server/utils/weatherPlans.ts` | 4 | forecast cache and re-check times, moves told within 2 days (technical) |
| `layers/booking/shared/utils/weather.ts` | 2 | re-check a forecast after 55 minutes on the day, 20 hours before (technical) |
| `layers/booking/shared/utils/liveDay.ts` | 3 | `UNDO_MS`, `CONTACT_BEFORE_MS`, `CONTACT_AFTER_MS` (technical; section 3) |
| `layers/booking/shared/utils/partner.ts` | 1 | the next morning is a day on (unit) |
| `layers/booking/shared/utils/split.ts` | 1 | a quote's last day ends at midnight (technical) |
| `layers/booking/shared/utils/splitReminders.ts` | 1 | `DAY` (unit) |
| `layers/groups/server/api/groups/[code]/act.post.ts` | 1 | a vote closes at least 10 minutes ahead (section 3) |
| `layers/memories/shared/utils/memories.ts` | 1 | a photo's time may be 5 minutes ahead (technical) |
| `layers/themes/server/api/interest/index.post.ts` | 2 | sign-ups an address in 10 minutes (section 3); a late phone sign-up logged after 5 (technical) |
| `layers/themes/server/utils/consentTime.ts` | 2 | section 3 |
| `layers/themes/server/utils/consentToken.ts` | 1 | section 3 |
