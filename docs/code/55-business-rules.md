# 55 Business rules

Every number or choice the business could want different (D267, #650), where it lives today, and where it is going. A business rule is an amount, percentage, time window or deadline, limit, who pays or bears a cost, what happens to late money, or which guests a feature is offered to. Each one becomes a setting with today's value as its default, bounds checked on the server, saved with two-step sign-in, a reason and the version read, audited, shown beside the rule it changes and applied forward only. The pattern: `layers/shared/shared/utils/ruleSettings.ts` (a group of fields with defaults and bounds), `server/utils/ruleSettings.ts` and `GET`/`PUT /api/admin/rules/:group` (stored as the platform setting `rules.<group>`), `<AdminRuleSettings group="…">` on the page (D268). Groups are registered in `server/utils/ruleGroups.ts`.

**The guard** (`tests/unit/docs/business-rules.test.ts`, with `scripts/lib/rule-numbers.mjs`): every UPPER_CASE constant in `server/` and each layer's `server/` and `shared/` that holds a number must have a row here naming it and its file, and no file may write more spans of time inline (`24 * HOUR`, `10 * 60_000`, `interval '3 days'`) than section 5 allows. A new rule fails it: make it a setting (D267), or, if it is a fixed guarantee or technical, add its row with why. A rule that moves to a setting keeps its row, with the group it moved to.

Owner: **platform** is a System setting (82Brands); **host** means each host should choose it for its own bookings (a host setting, platform default until the host's Settings has the group). Batches are the pull requests under #650, in order: 1 Weather (#651, done), 5 Reminders and alerts (#660, done), 6 Planner (#661, done), 7 Groups and memories (#662, done), 10 Concierge (#665, done), then the issue named on each row.

## 1. Already settings

| Rule | Where it lives | Setting | Decision |
| --- | --- | --- | --- |
| The weather change's calls: late payments, shares, time to pay, hours before the stop, swap refund, swaps offered, next-day moves | `layers/booking/shared/utils/weatherRules.ts` `WEATHER_RULES` | System → Weather (`rules.weather`) | D268 |
| Split payment: time to pay, deadline before the trip, least time to offer a split, smallest share, group booking hold | `layers/booking/shared/utils/split.ts` `SPLIT_DEFAULTS`, `SPLIT_BOUNDS`, `SPLIT_HOURS`, `SPLIT_LEAD_HOURS`, `SPLIT_MIN_MINUTES`, `SPLIT_MIN_PESEWAS` | System → Groups and split payment (`groups.split`) | D191 |
| Gift cards (amounts, validity, refund and extend windows, tries, alerts), referrals (offs, rewards, yearly cap) and affiliates (share, link days, smallest payout GH₵50) | `layers/booking/shared/utils/codes.ts` `DEFAULT_CODE_SETTINGS` | System → Gift cards and codes → Settings | D170, D171 |
| Taxes and withholding: rates, items, what guests see, gift cards' tax point, thresholds | `layers/catalogue/shared/utils/tax.ts` `DEFAULT_TAX_SETTINGS` | System → Taxes | D215, D216 |
| The concierge's monthly cap, alert percent and model rates | `layers/concierge/shared/utils/concierge.ts` `CONCIERGE_DEFAULTS`, `BOUNDS` | System → Concierge | D251 |
| Ask Help's monthly cap (GH₵100), email at (80%), questions a person a day (20), and who gets it (testers on, hosts and partners off; guests stay off, D239) | `layers/manual/shared/utils/askHelp.ts` `ASK_HELP_DEFAULTS`; `layers/manual/shared/utils/askHelpRules.ts` `ASK_HELP_RULES` | System → Concierge, Ask Help (`rules.ask_help`; was `help.ask`) | D269, D275 (#670) |
| Testers' pay: rate, bonus, caps, hours | `layers/testlab/shared/utils/labPay.ts` `DEFAULT_LAB_PAY` | System → Test Lab | D64 |
| The stay suggestions' points | `layers/catalogue/shared/utils/staySuggest.ts` `DEFAULT_WEIGHTS` | System → Suggestions (`stay_suggest.weights`) | #216 |
| A partner's cancellation scale (what the partner keeps, by days before) | `server/database/schema/organization.ts` `D9_SCALE` (the default for a new partner); `layers/booking/shared/utils/payouts.ts` `D9_PARTNER_SCALE` (the payout list's fallback for a partner with none) | Each partner's terms (Organisations) | D9 |
| Each occasion's deposit, balance days and refund tiers | `policy_preset`, chosen per theme | System → Themes | D9, D35 |
| Markup on a partner's net rate (15% by default), notice hours, daily instant allotment, weather lines (rain, wind) | `product.markup_percent`, `notice_hours`, `daily_instant_allotment`, `weather_rain_mm`, `weather_wind_kmh` | Each product (Catalogue) | D35, D8, D181 |
| Credit terms and limit for one company; a company's team allowance | `corporate_account` | Companies | D254, #103 |
| Push reminders: days before the trip and a balance's day (2), and the hours they go (08:00 to before 20:00); a split payer's last reminder before the deadline (3 hours), at least this long after their first (60 minutes), an organiser's Remind once in (6 hours); a partner's check counts as running out (30 days) and is still emailed up to (3 days) late; an occasion's missing bundle item emailed again after (3 days) | `layers/booking/shared/utils/reminderRules.ts` `REMINDER_RULES` | System → Reminders (`rules.reminders`); owner platform | D271 (#660) |
| The trip on the day: a pick-up is late after (15 minutes), a phone near the meeting place within (300 metres), the day ends after the last stop starts (3 hours) | `layers/booking/shared/utils/liveDayRules.ts` `LIVE_DAY_RULES` | System → Reminders (`rules.live_day`); owner host for late and near (platform default until the host's Settings has the group), platform for the end | D271 (#660) |
| The planner's day: drive from Accra (90 minutes), pick-up 07:00, back no earlier than 17:00, home late after 21:00, a day with no pick-up from 09:00, later days from 09:00, a free day until 18:00, check-in from 14:00, check-out 11:00, lunch 12:00 to a last start of 15:30, dinner from 18:30, too late after a flight 22:00, a flight with no time at 12:00, free time shown from 45 minutes, 15 minutes between stops, and an experience's, meal's and day pass's length (120, 75, 300 minutes) | `layers/catalogue/shared/utils/plannerDefaults.ts` `DAY_DEFAULTS`; `layers/catalogue/shared/utils/plannerRules.ts` `DAY_RULES` | System → Planner (`rules.planner_day`); owner platform, check-out host; a booking keeps its own (`booking.rules`) | D272 (#661) |
| Travel estimates: road over the straight line (130%), speed (60 km/h), minutes to get going (10) | `layers/catalogue/shared/utils/plannerDefaults.ts` `ROAD_DEFAULTS`; `layers/catalogue/shared/utils/plannerRules.ts` `ROAD_RULES` | System → Planner (`rules.near_you`); owner platform; kept on a booking | D272 (#661) |
| Airport pick-ups: wait from landing (45 minutes) and big bags a car (4) when the product doesn't say; arrivals a pick-up takes (8) and big bags an arrival (40) | `layers/catalogue/shared/utils/plannerDefaults.ts` `PICKUP_DEFAULTS`; `layers/catalogue/shared/utils/plannerRules.ts` `PICKUP_RULES` | System → Planner (`rules.airport_pickup`); owner host (platform default until the host's Settings has the group; each product's own wait and bags already); the wait is kept on a booking | D272 (#661) |
| Cards in the keep-or-skip deck (10); the day a plan starts on (business trip Tuesday, romantic and funeral weekends Friday, the rest Saturday) | `layers/catalogue/shared/utils/plannerDefaults.ts` `DECK_DEFAULTS`; `layers/catalogue/shared/utils/plannerRules.ts` `DECK_RULES` | System → Planner (`rules.planner`); owner platform (each occasion's own first day in System → Themes: #679) | D272 (#661) |
| An album's limits: photos and clips one person may add (60), an album holds (300), a photographer's set holds (200); a clip's length (30 seconds); a photo and a clip as sent (10 and 40 MB); the guest of honour's invite (7 days) | `layers/memories/shared/utils/memoryLimits.ts` `MEMORY_DEFAULTS`; `layers/memories/shared/utils/memoryRules.ts` `MEMORY_RULES` | System → Groups and split payment (`rules.memories`); owner platform; an album keeps its own from its first item (`group_plan.memory_rules`) | D273 (#662) |
| Shared plans: people a plan's list names (200); a surprise's stop opens before it starts (30 minutes) | `layers/groups/shared/utils/groupRules.ts` `GROUP_RULES` | System → Groups and split payment (`rules.groups`); owner platform | D273 (#662) |
| The concierge's limits: messages in a conversation (20), new conversations a phone (5) and an address (30) a day, model calls a message (6), a message's and a reply's characters (500, 1,200), tokens a call (500), seconds before the planner answers (20), days one availability look covers (14) | `layers/concierge/shared/utils/conciergeRules.ts` `CONCIERGE_LIMIT_RULES`, from `layers/concierge/shared/utils/concierge.ts` `CONCIERGE_LIMITS` (the values as built, which the blind model test runs on) and `CONCIERGE_TOOLS` (`conciergeTools()` with the days) | System → Concierge (`rules.concierge_limits`), beside the cap; owner platform | D274 (#665) |

## 2. Rules still in code: to become settings

| Rule | Today | Where it lives | Owner | Sensible bounds | Batch |
| --- | --- | --- | --- | --- | --- |
| How long a booking's places are held while the guest pays | 15 minutes | `layers/booking/shared/utils/holds.ts` `HOLD_MINUTES` | platform | 10 to 60 minutes (Paystack's checkout must fit) | 2 Booking (#657) |
| Bookings waiting to be paid per phone or email for the same stop | 3 | `layers/booking/shared/utils/holds.ts` `LIVE_HOLDS_PER_CONTACT` | platform | 1 to 10 | 2 Booking (#657) |
| A group larger than this asks for a quote instead of booking | 10 guests | `layers/booking/shared/utils/holds.ts` `QUOTE_ABOVE_GUESTS` | host | 2 to 100 | 2 Booking (#657) |
| How far ahead a booking can be made | 548 days (18 months) | inline in `layers/booking/server/utils/moveBooking.ts`, `layers/catalogue/server/utils/planQuote.ts`, `layers/catalogue/server/utils/v1Read.ts`, `layers/catalogue/server/api/stays.get.ts`, `layers/catalogue/server/api/stays/suggest.get.ts` | platform | 30 to 730 days, never more than slots are made for (below) | 2 Booking (#657) |
| How far ahead departures (slots) are made | 120 days | `layers/catalogue/shared/utils/slots.ts` `SLOT_DAYS` | platform | 30 to 730 days | 2 Booking (#657) |
| How far ahead an experience page lists availability | 90 days | inline in `layers/catalogue/server/api/experiences/[slug].get.ts`, `layers/catalogue/server/utils/geoRecords.ts` | platform | 14 to 365 days | 2 Booking (#657) |
| A quote request counts as late after | 24 hours | `layers/booking/shared/utils/staff.ts` `QUOTE_LATE_HOURS` | host | 1 to 168 hours | 2 Booking (#657) |
| Balances shown as coming due within | 7 days | `layers/booking/shared/utils/staff.ts` `BALANCE_AHEAD_DAYS` | host | 1 to 30 days | 2 Booking (#657) |
| A visit is credited to where it came from for | 30 days | `layers/booking/shared/utils/cameFrom.ts` `CAME_FROM_DAYS` | platform | 1 to 90 days | 2 Booking (#657) |
| Partners answer asks between these hours, and in the day within | 07:00 to 20:00; 4 hours, else by 10:00 next morning | `layers/booking/shared/utils/partner.ts` `OPEN_HOUR`, `CLOSE_HOUR`, `NEXT_MORNING_HOUR` and inline `4 * HOUR` | host (platform default) | open 05:00 to 12:00, close 16:00 to 23:00, 1 to 12 hours, next morning 07:00 to 14:00 | 3 Partner answers (#658) |
| The launch cancellation terms (a full refund 14 days or more before, half 7 to 13, none under 7) when neither the stop nor the occasion has its own | 14/100, 7/50, 0/0 | `layers/catalogue/shared/utils/cancellation.ts` `LAUNCH_TERMS` | platform | tiers 0 to 90 days, 0 to 100%, never beating the partner's (D9) | 4 Terms and fees (#659) |
| Paystack's fee in Ghana, grossed into net-rate prices | 1.95% | `layers/catalogue/shared/utils/pricing.ts` `PAYSTACK_FEE_GH` | platform | 0 to 5% (Paystack's published rate) | 4 Terms and fees (#659) |
| The largest payout sent as one transfer; above it, pay by hand | GH₵20,000 | `layers/booking/server/utils/payoutList.ts` `TRANSFER_CAP_PESEWAS` | platform | GH₵100 to Paystack's own transfer limit | 4 Terms and fees (#659) |
| People who may join one shared plan (members, not the list) | 200 | inline in `layers/groups/server/api/groups/[code]/join.post.ts` | platform | 10 to 200 (a day is priced for 200) | later (#650) |
| A group's budget and a company's allowance can't pass | GH₵1,000,000 | `layers/groups/shared/utils/groupMoney.ts` `BUDGET_MAX_PESEWAS`; `layers/booking/shared/utils/corporate.ts` `ALLOWANCE_MIN_PESEWAS`, `ALLOWANCE_MAX_PESEWAS` | platform | the bounds of a setting each group or company sets | 8 Companies and credit (#663) |
| A rate card lasts at most | 366 days | `layers/booking/shared/utils/corporate.ts` `CARD_MAX_DAYS` | platform | 30 to 730 days | 8 Companies and credit (#663) |
| Credit: longest terms, smallest and largest limit | 60 days; GH₵1; GH₵1,000,000 | `layers/booking/shared/utils/credit.ts` `CREDIT_DAYS_MAX`, `CREDIT_LIMIT_MIN`, `CREDIT_LIMIT_MAX` | platform | 7 to 120 days; the limits' own bounds | 8 Companies and credit (#663) |
| Guest data is forgotten after; albums after; a shared plan's data after; a trip's link works after the trip for; a booking link at least | 24 months; 13 months (380 days); 60 days; 60 days; 14 days | `layers/booking/shared/utils/retention.ts` `GUEST_RETENTION_MONTHS`, `MEMORY_RETENTION_MONTHS`; inline in `layers/memories/server/utils/memoryRetention.ts`; `layers/groups/server/utils/groupData.ts` `FORGET_AFTER_DAYS`; inline in `layers/booking/server/api/trips/[token].get.ts` and `layers/booking/server/utils/bookingLink.ts` | platform | the privacy notice quotes each: the batch makes the notice read the setting, and a change publishes a new notice version (D267: "keeps guests' data or the law safe" only for the lower limits the law sets) | 9 Retention (#664) |
| The concierge's conversations are kept after the last message | 30 days | `layers/concierge/shared/utils/concierge.ts` `CONCIERGE_LIMITS` (`keepDays`) | platform | follows the privacy notice (batch 9) | 9 Retention (#664) |

## 3. Fixed guarantees: stay code (D193, D267)

They keep money, guests' data or the law safe, so no setting may switch them off.

| Guarantee | Where it lives | Why it is fixed |
| --- | --- | --- |
| The browser never marks anything paid; amounts come from the server; money moves need two-step sign-in; messages go through the outbox; no guest contact in logs | `tests/unit/platform/browser-never-paid.test.ts`, `guestPricePesewas()`, `requireTwoStep()`, `server/utils/outbox.ts` | CLAUDE.md, Critical rules |
| A Paystack checkout link is reused for 30 minutes, not opened twice | `layers/booking/server/utils/startCheckout.ts` `CHECKOUT_REUSE_MINUTES` | stops a guest paying twice for one charge |
| A sign-in code for a shared plan lasts 10 minutes and allows 5 tries | `layers/groups/server/utils/groupData.ts` `CODE_MINUTES`, `CODE_TRIES` | security |
| A quote, booking or invoice is sent again at most once in 2 or 10 minutes; at most 6 phones per booking and 3 per album member get reminders; a member's album keys | `layers/booking/server/utils/bookingMessages.ts` `RESEND_GAP_MINUTES`; `layers/booking/shared/utils/corporate.ts` `INVOICE_RESEND_MINUTES`; `layers/booking/server/api/bookings/[code]/push.post.ts` `PHONES_PER_BOOKING`; `layers/memories/server/api/memories/[code]/remind.post.ts` `PHONES_PER_MEMBER`; `layers/memories/server/utils/memoryData.ts` `MEMBER_MAX_KEYS` | stops messages being used to spam people |
| A driver sees the guest's contact only from 2 hours before to 2 hours after the pick-up | `layers/booking/shared/utils/liveDay.ts` `CONTACT_BEFORE_MS`, `CONTACT_AFTER_MS` | guests' data (D205) |
| A consent token lasts 8 days; a consent time may be at most 5 minutes ahead or 24 hours behind | `layers/themes/server/utils/consentToken.ts` `CONSENT_TOKEN_DAYS`; inline in `layers/themes/server/utils/consentToken.ts`, `layers/themes/server/utils/consentTime.ts` | the record of consent the law asks for |
| Interest sign-ups: 5 an address in 10 minutes | inline in `layers/themes/server/api/interest/index.post.ts` | abuse |
| The concierge takes at most 10 messages a minute from one address | `layers/concierge/shared/utils/concierge.ts` `CONCIERGE_LIMITS` (`messagesPerMinute`) | abuse (D251, D274) |
| Ask Help takes at most 6 questions a minute from one person | `layers/manual/shared/utils/askHelp.ts` `ASK_HELP_LIMITS` (`perMinute`) | abuse, under the daily limit that is a setting (D269, D275) |
| Ask Help's questions and answers are kept 30 days, then deleted | `layers/manual/shared/utils/askHelp.ts` `ASK_HELP_LIMITS` (`keepDays`) | people's data: D269 fixed it with what is sent; #664 may reopen it beside the concierge's 30 days, with the privacy notice |
| A swap in a shared plan closes at least 10 minutes ahead | inline in `layers/groups/server/api/groups/[code]/act.post.ts` | a vote can't be closed before people see it |

## 4. Technical limits and units: not business rules

| Constant | Where it lives | What it is |
| --- | --- | --- |
| `HOUR`, `DAY`, `DAY_MS` | `layers/booking/shared/utils/partner.ts`, `layers/booking/shared/utils/split.ts`, `layers/booking/shared/utils/splitReminders.ts`, `layers/booking/shared/utils/weatherChange.ts`, `layers/booking/server/utils/moveBooking.ts`, `layers/catalogue/server/api/stays.get.ts`, `layers/catalogue/server/api/stays/suggest.get.ts`, `layers/catalogue/server/utils/planQuote.ts`, `layers/catalogue/server/utils/stayOptions.ts`, `layers/catalogue/server/utils/v1Read.ts`, `layers/catalogue/shared/utils/planChat.ts`, `layers/catalogue/shared/utils/quote.ts`, `layers/catalogue/shared/utils/stayDates.ts` | units |
| `CEDI` | `layers/booking/shared/utils/codes.ts` | 100 pesewas |
| `ASK_HELP_LIMITS` (`questionChars`, `sections`, `sectionChars`, `totalChars`, `maxOutputTokens`, `answerChars`, `timeoutSeconds`) | `layers/manual/shared/utils/askHelp.ts` | the size and wait of one Ask Help call: a 300-character question, 5 manual sections of up to 4,000 characters and 12,000 in all, 700 tokens written, 2,000 characters of answer kept, 20 seconds. Fixed as how a call is built, not a business choice (D269); what Ask Help may spend is its cap, a setting (D275) |
| `GUESTS_MAX` | `layers/groups/shared/utils/groupRoster.ts` | the quote engine's largest group (`planRequest`): a shared plan's size never grows past it |
| `MB` | `layers/memories/shared/utils/memoryLimits.ts` | bytes in a megabyte |
| `PAGE` | `layers/booking/server/utils/staffBookings.ts`, `layers/customers/server/utils/guestsQuery.ts` | rows a page |
| `CAME_LIMIT` | `layers/booking/server/utils/staffBookings.ts` | rows read for a report |
| `MAX` | `layers/booking/server/utils/guestData.ts`, `layers/testlab/server/api/lab/evidence/index.post.ts` | rows in a search; bytes in a tester's evidence |
| `MAX_BODY`, `RPC` | `layers/booking/server/routes/mcp.ts`, `layers/booking/server/mcp/protocol.ts` | the MCP protocol |
| `RETRY_MS`, `PAYMENT_EVENT_RETRIES` | `layers/booking/server/utils/lateAlerts.ts`, `layers/booking/server/utils/themeBundleAlerts.ts`, `layers/catalogue/server/utils/checkReminders.ts`, `layers/booking/server/utils/paymentJobs.ts` | retrying a failed send or notice |
| `REFERRAL_USES` | `layers/catalogue/server/utils/planQuote.ts` | "no limit" for a referral code in the quote engine |
| `WEATHER_DAYS_AHEAD` | `layers/booking/shared/utils/weather.ts` | how far MET Norway forecasts |
| `MAX_ROOMS_EACH`, `MAX_COMBOS` | `layers/catalogue/shared/utils/staySuggest.ts` | search size |
| `PDF_LINE`, `MARGIN`, `SIZE`, `LEAD` | `layers/booking/shared/utils/payouts.ts`, `server/utils/simplePdf.ts` | PDF layout |
| `ETA_CHOICES`, `UNDO_MS`, `BANDS`, `WORDS`, `WORST`, `MOTION`, `MUTED_INK_SHARE` | `layers/booking/shared/utils/liveDay.ts`, `layers/catalogue/shared/utils/planChat.ts`, `layers/catalogue/shared/utils/planChange.ts`, `layers/catalogue/shared/utils/quote.ts`, `layers/themes/shared/utils/motion.ts`, `layers/themes/shared/utils/themeSkin.ts` | screens, words and parsing |
| `NOTE_MAX`, `ROSTER_NOTE_MAX`, `SURPRISE_TEASE_MAX`, `SURPRISE_WEAR_MAX`, `SURPRISE_CLUE_MAX`, `MAX_NAME`, `MAX_MINUTES` | `layers/booking/shared/utils/notes.ts`, `layers/groups/shared/utils/groupRoster.ts`, `layers/groups/shared/utils/surprise.ts`, `layers/catalogue/shared/utils/savedLists.ts`, `layers/testlab/shared/utils/testPlanMd.ts` | text lengths |
| `MAX_LISTS`, `MAX_ITEMS`, `MAX_PHOTOS`, `ORG_FILE_MAX_BYTES` | `layers/catalogue/shared/utils/savedLists.ts`, `layers/catalogue/shared/utils/photos.ts`, `layers/files/shared/utils/orgFiles.ts` | lists kept on a phone; a product's photos; a file's size |
| `START_PLACES` | `layers/catalogue/shared/utils/nearYou.ts` | the places a guest can start from, with their positions: data, changed by pull request with the /near pages (D272) |
| `PHOTO_LONG_EDGE`, `SMALL_EDGE`, `SMALL_MAX_BYTES`, `QUEUE_MAX_DAYS`, `MEMORY_POLL_MS`, `GROUP_POLL_MS`, `CRC_TABLE`, `ZIP_PART_BYTES` | `layers/memories/shared/utils/memories.ts`, `layers/groups/shared/utils/groupPlan.ts`, `layers/memories/server/utils/zip.ts` | image sizes, offline queue, polling, downloads |

## 5. Spans of time written inline

The guard counts them per file; a file may not gain one. Rules among them are in section 2 or 3.

| File | Count | What |
| --- | --- | --- |
| `layers/booking/server/api/admin/platform/home.get.ts` | 1 | a report covers at most 400 days (technical) |
| `layers/booking/server/api/host/[slug]/home.get.ts` | 1 | the same |
| `layers/catalogue/server/api/host/[slug]/assistants.get.ts` | 1 | the same |
| `layers/booking/server/api/trips/[token].get.ts` | 1 | a trip's link after the trip (batch 9) |
| `layers/booking/server/utils/bookingLink.ts` | 4 | a booking link's life (batch 9) |
| `layers/booking/server/utils/cardTotals.ts` | 3 | months in a report (technical) |
| `layers/booking/server/utils/monthlyTotals.ts` | 2 | the same |
| `layers/booking/server/utils/withheld.ts` | 3 | the same |
| `layers/booking/server/utils/giftCards.ts` | 1 | cards a buyer a day (the day of `cardsPerBuyerPerDay`, a setting) |
| `layers/booking/server/utils/referrals.ts` | 1 | rewards a year (the year of `referrerCapPerYear`, a setting) |
| `layers/booking/server/utils/lateAlerts.ts` | 1 | `RETRY_MS` (technical) |
| `layers/booking/server/utils/themeBundleAlerts.ts` | 1 | the same |
| `layers/catalogue/server/utils/checkReminders.ts` | 1 | the same |
| `layers/booking/server/utils/liveTrip.ts` | 1 | an undo lasts 2 minutes (technical) |
| `layers/booking/server/utils/moveBooking.ts` | 1 | how far ahead a booking can be made (batch 2) |
| `layers/catalogue/server/utils/planQuote.ts` | 1 | the same |
| `layers/catalogue/server/utils/v1Read.ts` | 1 | the same |
| `layers/catalogue/server/api/stays.get.ts` | 1 | the same |
| `layers/catalogue/server/api/stays/suggest.get.ts` | 1 | the same |
| `layers/catalogue/server/api/experiences/[slug].get.ts` | 1 | availability listed ahead (batch 2) |
| `layers/catalogue/server/utils/geoRecords.ts` | 1 | the same |
| `layers/booking/server/utils/paymentJobs.ts` | 2 | a notice or refund retried after 2 and 10 minutes (technical) |
| `layers/booking/server/utils/payoutList.ts` | 2 | a transfer not found after 10 and 30 minutes (technical, Paystack) |
| `layers/booking/server/utils/receipts.ts` | 1 | a stuck send retried after 10 minutes (technical) |
| `layers/booking/server/utils/splitReminders.ts` | 2 | a stuck send retried after 10 minutes; a refused round tried again for 6 hours (technical) |
| `layers/booking/server/utils/weatherChanges.ts` | 2 | a held place lasts 10 minutes while a change applies; told outcomes within 3 days (technical) |
| `layers/booking/server/utils/weatherPlans.ts` | 4 | forecast cache and re-check times, moves told within 2 days (technical) |
| `layers/booking/shared/utils/weather.ts` | 2 | re-check a forecast after 55 minutes on the day, 20 hours before (technical) |
| `layers/booking/shared/utils/liveDay.ts` | 3 | `UNDO_MS`, `CONTACT_BEFORE_MS`, `CONTACT_AFTER_MS` (technical; section 3) |
| `layers/booking/shared/utils/partner.ts` | 3 | partner answers (batch 3) |
| `layers/booking/shared/utils/split.ts` | 1 | a quote's last day ends at midnight (technical) |
| `layers/booking/shared/utils/splitReminders.ts` | 1 | `DAY` (unit) |
| `layers/groups/server/api/groups/[code]/act.post.ts` | 1 | a vote closes at least 10 minutes ahead (section 3) |
| `layers/memories/server/utils/memoryRetention.ts` | 1 | albums go after 380 days (batch 9) |
| `layers/memories/shared/utils/memories.ts` | 1 | a photo's time may be 5 minutes ahead (technical) |
| `layers/testlab/server/api/lab/evidence/index.post.ts` | 2 | unused evidence goes after 2 days, reviewed after 60 (batch 9) |
| `layers/themes/server/api/interest/index.post.ts` | 2 | sign-ups an address in 10 minutes (section 3); a late phone sign-up logged after 5 (technical) |
| `layers/themes/server/utils/consentTime.ts` | 2 | section 3 |
| `layers/themes/server/utils/consentToken.ts` | 1 | section 3 |
