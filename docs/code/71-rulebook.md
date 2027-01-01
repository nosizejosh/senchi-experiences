# 71 The rulebook: business limits as numbered rules

Decisions D430 (#1086), D431 (#1087) and D432 (#1091), epic #1085. Every limit the business runs on is a rule with a number, R1 onward, in `layers/rules/shared/utils/rulebook.ts`. People change it in System → Rules; pages, jobs and AI desks read it by its id. It builds on the settings pattern in [55](55-business-rules.md).

## Read a limit

```ts
import { ruleLimits } from '../../../rules/server/utils/rulebook'

const { partnerPercent } = await ruleLimits('R5')
```

It gives **null for a limit nobody has chosen** (`notSet`): handle it, and never read it as 0, or a block such as R10 would stop everything on its first day. What is stored is read field by field, so a bound narrowed later keeps what was saved.

Never write the number, and never copy it into a setting of your own. A limit that already lives in another setting stays there, and the rule names it in `kept` (R14's late quote, R18's time to answer, R29's ask, R32's caps, one for each AI desk): one number, one place. `page: null` is one that is code and no setting, as R33's mark is (D436).

## Add or change a rule

- **A new rule** takes the next number. An id is never used again, even when its rule goes.
- It needs a measure (`measure` is the series' name, `measures` the sentence people read), limits with bounds and defaults, how often it is checked, a response, a level for each breach (or `block`) and an owner. `tests/unit/rules/rulebook.test.ts` fails one without them, an id that isn't registered anywhere in `app/`, `layers/`, `server/` or `scripts/`, a default that moved from the plan's, and a row below that doesn't match the registry.
- **`built`** says what the code does today and where. Add to it when a rule starts to be enforced; `whole: true` only when that is all of it. The page's label comes from it (`rulebookState()`), so it never says something is stopped when it isn't. **`except`** says what gets past a rule that is otherwise built (R17).
- **`notSet`** marks a limit the plan names without a figure: 0 is shown as "Not set" on the page and in the history, and is null to code.

- **`waits`** names the issue a rule's measure waits for. Take it off when its function starts to answer: the label goes from Pending to Measured, and a test fails when the two disagree. **`gap`** says which part of a measured rule nothing works out yet: the label is then Partly measured.

## How it is kept

| What | Stored as | Changed by |
| --- | --- | --- |
| A rule's limits and levels | `rules.r5` | `PUT /api/admin/rulebook/R5` |
| Its owner | `rules.r5-owner` | `PUT /api/admin/rulebook/R5/owner` |
| How the rules work: responses accepted unchanged before level 2 (20), days the measures are worked out again each night (35), days a cash balance counts (7) | `rules.rulebook` | `PUT /api/admin/rulebook/rulebook` |

- All go through `saveRules()`: a sys-admin with two-step sign-in, a reason, the bounds, the version read (409), `setting_change`, and the event log. `GET /api/admin/rulebook` lists the rules; `GET /api/admin/rulebook/:id` gives one with its history.
- **The keys are lower case** (`rules.r5`), or the event log keeps no id and a change wouldn't say which rule it was.
- **The owner is apart** because a stored group that fails its check falls back whole to its defaults: an owner who stops being a sys-admin must not take the limits with them. The rule is then the platform's owner's, whose is the first address in `NUXT_SUPER_ADMIN_EMAILS`, and the page says who had it. The stored owner stays until someone chooses, so it is theirs again if they become a sys-admin again.
- **Level 2** is refused until `acceptedUnchanged()` reaches the number set: the playbooks' tasks done as they were written ([76](76-playbooks.md)).
- These groups aren't in `server/utils/ruleGroups.ts`, so `/api/admin/rules/R5` is a 404: the rulebook's own routes are the only way in, and the only place level 2 is checked.

## The rules

Limits as the plan has them, with what each may be set to; System → Rules has today's. Josh owns all of them to start (D430). **Meant for** is the level the plan means each breach to reach. All start at 1, and R30 at 0.

| Rule | Name | Measure | Limits | Checked | Meant for | Today |
| --- | --- | --- | --- | --- | --- | --- |
| R1 | What we keep of what guests spend | `kept_share_30d` | Keep at least: 20% (5% to 60%); Never under: 18% (1% to 60%) | Every day | 1, 3 | Measured |
| R2 | Fixed costs against what we keep | `fixed_cost_share_quarter` | At most, in 2028: 70% (20% to 200%); At most, from 2029: 55% (20% to 200%) | Every month | 1 | Measured |
| R3 | Cash in reserve | `cash_reserve` | Keep at least: 2 months (1 month to 12 months); …and of last month's guest spend: 10% (0% to 100%); Ads pause under: 1 month (1 month to 12 months) | Every week | 1, 2 | Measured |
| R4 | How close sales are to VAT | `vat_turnover_12m` | VAT registration at: GH₵750,000 (GH₵100,000 to GH₵10,000,000); Warn at: 60% (10% to 95%); Warn again at: 80% (10% to 100%) | Every week | 1 | Measured |
| R5 | Refunds | `refund_share_60d` | At most, overall: 1.50% (0.10% to 20.00%); At most, for one partner: 5% (1% to 50%) | Every day | 2 | Partly built |
| R6 | Companies that owe us | `company_overdue` | No invoice unpaid more than: 14 days (1 day to 90 days) | Every day | 2 | Partly built |
| R7 | Leaning on one company | `company_concentration_12m` | One company, at most: 20% (5% to 100%) | Every month | 1 | Measured |
| R8 | What a booking costs to win | `cost_to_win` | At most, of what a booking leaves us: 25% (5% to 100%); A breach after: 7 days (1 day to 60 days); A day out, until we can measure it: GH₵155 (GH₵0 to GH₵20,000); A weekend: GH₵200 (GH₵0 to GH₵20,000); A group trip: GH₵304 (GH₵0 to GH₵20,000); A company day: GH₵848 (GH₵0 to GH₵20,000); A hunt: GH₵575 (GH₵0 to GH₵20,000) | Every day | 2 | Partly built |
| R9 | No ads before ratings | `ads_need_ratings` | Ratings a product needs first: 5 (1 to 50) | Each time, when a campaign starts | block | Partly built |
| R10 | What offer codes give away | `codes_budget` | Budget a month: Not set (Not set to GH₵100,000) | Each time, when a code is used | block | Partly built |
| R11 | Guests and companies who come back | `repeat_rate_12m` | Guests, at least: 25% (1% to 100%); Companies, at least: 50% (1% to 100%) | Every month | 1, 3 | Partly built |
| R12 | Groups that bring the next organiser | `group_loop_6m` | New organisers for every 10 group trips, at least: 3 (1 to 50) | Every month | 1 | Measured |
| R13 | Every lead has a next step | `lead_next_step_age` | At most: 7 days (1 day to 60 days) | Every day | 3 | Measured |
| R14 | Quotes go out in a day | `quote_turnaround` | Tell the owner at: 20 hours (1 hour to 96 hours) | Every hour | 1 | Partly built |
| R15 | Enough quotes out | `quote_coverage` | Quotes out, at least this many times the target: 3 (1 to 10); Company days wanted a month: Not set (Not set to 100) | Every week | 2, 3 | Measured |
| R16 | Leaning on one partner | `partner_concentration_90d` | One partner, at most: 40% (10% to 100%) | Every week | 2 | Measured |
| R17 | Nothing on sale untried | `product_on_sale` | none: yes or no | As it happens, whenever a product is published or booked | block | Blocked in code |
| R18 | Partners answer, and mostly yes | `partner_answers` | Said yes to, at least: 90% (10% to 100%) | Every day | 2 | Partly built |
| R19 | What guests rate a stop | `stop_rating_last10` | Ratings the average is of: 10 (5 to 50); Average, at least (in tenths: 45 is 4.5 stars): 45 (30 to 50); Suggest a pause under (in tenths: 40 is 4.0 stars): 40 (20 to 50); One or two stars read within: 24 hours (1 hour to 96 hours) | Each time, when a rating comes in | 3, 2 | Partly measured |
| R20 | Partners paid on time | `partner_paid_days` | At most: 7 days (1 day to 60 days) | Every week | 1 | Measured |
| R21 | Work for every partner | `bookings_per_partner` | A month, at least: 2 (1 to 50) | Every month | 1 | Measured |
| R22 | What it costs to try one | `cost_per_tested_experience` | Each, at most: GH₵400 (GH₵50 to GH₵10,000); Packs right first time, at least: 90% (10% to 100%) | Every month | 1 | Measured |
| R23 | Something to do in every open area | `atlas_coverage` | Found, at least: 3 (1 to 50); Bookable, at least: 1 (1 to 50) | Every week | 2 | Measured |
| R24 | Tips get an answer | `tip_verdict_days` | At most: 7 days (1 day to 60 days) | Every day | 2 | Partly built |
| R25 | Tips worth paying for | `tip_bad_share` | Wrong or made up, at most: 15% (1% to 100%); Rewards for one spotter a month, at most: Not set (Not set to GH₵20,000) | Each time, when a tip is judged | 2 | Built |
| R26 | Every stop confirmed the day before | `stops_confirmed_by` | All confirmed by: 18:00 (12:00 to 22:00); Call the owner at: 20:00 (12:00 to 23:00) | Every day, at the time to confirm by | 2 | Partly built |
| R27 | Drivers' details on the morning | `driver_details_by` | Known by: 08:00 (05:00 to 12:00); Checked at: 07:30 (05:00 to 12:00); For a start before then, and a car not chosen, checked the evening before at: 18:00 (12:00 to 22:00); …and whoever is on duty called, or the host told, at: 20:00 (12:00 to 23:00) | Every day, at the time set | 2 | Partly built |
| R28 | Someone answers when it goes wrong | `incident_first_response` | Within: 15 minutes (1 minute to 120 minutes) | As it happens | 2, 3 | Partly built |
| R29 | Ask how it was, and answer | `review_reply`, `review_asked` | A review answered within: 48 hours (1 hour to 168 hours) | Every day | 2, 3 | Partly built |
| R30 | Gates to the next stage | `gates` | G1: paid bookings: 40 (1 to 10,000); G1: company days: 4 (0 to 1,000); G1: ratings: 20 (0 to 10,000); G1: kept of guest spend: 20% (1% to 60%); G2: months above break-even: 3 months (1 month to 24 months); G2: partners tried in person: 25 (1 to 1,000); G2: company accounts: 12 (0 to 1,000); G3: sales a month: GH₵400,000 (GH₵10,000 to GH₵100,000,000); G3: run without the owner for: 30 days (1 day to 365 days) | Every week | 0 | Partly measured |
| R31 | When to stop and think again | `stop_rules` | First stop date: 30 Sept 2027; …with fewer paid bookings than: 40 (1 to 10,000); …or fewer company days than: 4 (0 to 1,000); Second stop date: 30 Jun 2028; Any quarter keeping under: 18% (1% to 60%); …or with cash for fewer months than: 1 month (1 month to 12 months) | Every week | 1 | Partly built |
| R32 | What AI may spend | `ai_spend` | none of its own: The concierge, a month; Ask Help, a month; Each other desk, a month | As it happens | 2 | Built |
| R33 | AI passes its tests first | `ai_tests` | none of its own: Passes, at least | Each time, when a prompt, a tool or a model changes | block | Blocked in code |
| R34 | AI uses only its own tools | `agent_actions` | none: yes or no | As it happens | block | Blocked in code |
| R35 | Personal data stays in | `personal_data` | none: yes or no | Each time, on every send | block | Partly built |
| R36 | Leaning on one channel | `channel_dependency` | One outside channel, at most: 30% (5% to 100%); Direct, at least: 60% (0% to 100%) | Every week | 1 | Measured |
| R37 | Fixes finished on time | `capa_clocks` | Contained within: 24 hours (1 hour to 168 hours); Cause found within: 7 days (1 day to 60 days); Closed within: 30 days (1 day to 180 days); Checked again at: 60 days (1 day to 365 days); Late at once, at most: 5 (0 to 100) | Every day | 1 | Built |
| R38 | Risks looked at, papers renewed | `risk_review` | Every risk reviewed in the last: 35 days (7 days to 365 days); Say so before one lapses by: 30 days (1 day to 180 days) | Every day | 1 | Measured |
| R39 | What finding places may cost | `place_lookups` | A month, at most: 10,000 (0 to 1,000,000); From one address in a day, at most: 500 (10 to 100,000) | As it happens | 1 | Built |

## The measures (D431)

One function for each measure in `layers/rules/server/measures/work.ts`, listed in `MEASURES`. One is only watched, with no rule and no limit: `guide_interest`, how many people asked the guide to tell them (D516). Each answers for a day with its parts, and its comment says exactly what it counts. The jobs keep the answers in `rule_measure`: one row for each organisation, measure, day and part.

| What | How |
| --- | --- |
| **Whose** | 82Brands' rows are the whole platform's. `hosts: true` works one out for each host too (what is kept, refunds) |
| **Over dates** | Worked out at 06:37 Accra time, after Monday's payout list, to the end of the day before. Worked out again for the 35 days before that and for the ends of the last 12 months, so a late refund or a write-off months on still shows |
| **First answer stands** (`once`) | R11, R12, R15, R19, R21 and the partners and companies in R30: what they read changes later without anyone correcting it (people are forgotten 60 days after a group's trip, a product is taken off sale, a partner leaves, a quote is sent again). A day that has a value keeps it |
| **As of now** (`now: true`) | R6, R9, R13, R14, R17, R26, R27, R28, R29's reply (#1098), R32, R33, R37, R38 and R39, and `come_backs_due`, which only R11's playbooks read ([93](93-come-back-messages.md)): read each hour for today. A past day of these is what was read then, and can't be worked out again |
| **A setting it reads** | As it was on the day (`ruleLimitsOn()`, `rulesOn()`), so changing one never rewrites the past |
| **`part`** | `''` is the whole (the largest, or the fewest, where each has its own); else `partner:<id>`, `company:<id>`, `product:<id>`, `channel:<source>`, `stop:<booking line>` (R26, R27; `late:` is one on its own day, `early:` tomorrow's pick-up before R27's time), `incident:<id>` (R28, one nobody has answered), `over:<campaign>` (R8, the days in a row a logged campaign has cost too much, [90](90-channel-cost.md)), or a word (`guests`, `direct`, `g1_kept`) |
| **`value`, `unit`** | A whole number. `bp` is hundredths of a percent, `hundredths` of a star, a trip or a month |
| **`top`, `bottom`** | What a share is of, so a person can check it against Reports |
| **`why`** | Set exactly when there is no value (a database check): a word from `WHY_NOT` in `layers/rules/shared/measures/sums.ts` |

- **Money is Reports' (D370).** `moneyFor()` dates each figure as `monthlyTotals()` does and puts it through the same `totalsRows()`, month by month and host by host. Change how one dates or counts something and change the other: `measures-check.mjs` compares them over a seeded month, before and after a late refund.
- **What is kept on one booking** (`keptOn()`, for R7) is Home's margin on its partners' stops (`bookingMarginPesewas()`), and its host's own stops less their taxes and what the host is paid for them.
- **One run at a time.** The night's and one a sys-admin asks for share a queue, so an older answer is never saved over a newer one. A run stops between days when its job is told to, and after five failures in a row.
- **Never return 0 for "can't say".** `share()` gives `no()` with a reason when there is nothing to take a share of.
- **No guest is in it.** A guest who came back is counted inside the database query as a number; no phone or email leaves it, and a check reads every row for one.
- **R8 for yesterday is worked out again at once** when ad spend is saved or taken off (`workOutYesterday()`, #1097): typed spend comes after the morning's run.
- **To read it:** `GET /api/admin/measures` (the latest of each), `GET /api/admin/measures/:measure?from&to&host` (its days). `POST /api/admin/measures {from, to}` asks the night's job to work days out again (202), for a correction older than the night looks back. Sys-admins only; RLS is on with no policy.
- **Short names stay out of `shared/utils`.** `sums.ts` and `measures/` are imported by path, since Nuxt would give `share` and `is` to every file.

**What some of them don't see.** R19 counts only products on sale (#1223), so taking one off sale clears it from the next morning. A rating left out later doesn't change a day already answered. R11 knows a guest by phone, else by email, so one who used each once is two people. R12 counts only plans whose people are still kept (60 days after the trip by default), so it is really the last two months. Its part `people` is of those who had never planned a trip, the share who did once theirs was paid (#1100, D494), watched with no limit. R14's time to send is to the latest quote sent, unless the quote is linked to a lead (D440). **Partners' money counts once a stop is on a payout,** the Monday after, as in Reports: R1's newest days look better than they are, so test R1 on `once_listed`, which takes off the stops still to be listed. R16, R20 and R4's margin have the same lag. R36 counts a night Booking.com doesn't explain as its booking. Until a host is paid from the payout list (D328), all of its own stays' money is in Kept, as in Reports, so R1 reads high for as long as that is so. R34 counts only what a desk tried past its own list, a photo it may not be shown or one put in the question among them (#1330): not a desk, or its photos, switched off or over a limit, and not a bad file.

## Costs, cash and ad spend (D432)

What the money rules need and the app can't know, entered in System → Costs and cash. One table, `rule_entry`: `kind` is `cost` (the 1st of its month, one of six lines), `cash` (a day, `bank` or `paystack`) or `spend` (a day, the channel and campaign as the links have them). The pure part is `layers/rules/shared/measures/entries.ts`; reading, saving and what is missing are `layers/rules/server/entries/entries.ts`.

- **Missing is never 0.** `costsByMonth()` gives a month only when all six lines are in. `cashOn()` needs both accounts on one day, no older than the setting. `spendGaps()` asks for each day of a campaign from its first entry, until a day entered as 0 says it stopped. `monthsAbove()` gives null for a month it can't say about. A measure that lacks one answers `needs_costs`, `needs_cash` or `needs_spend`.
- **`missingEntries()`** is what the page lists, and what the control room counts at its top ([75](75-control-room.md)).
- **Meta's days join them** (#1097, D502): `liveEntries()` adds what Meta said of a logged campaign's day where nobody entered it ([90](90-channel-cost.md)). The Costs page lists only what was entered.
- **An entry is ended, never changed:** `ended_at` and `ended_by`, and a new row. A partial unique index allows one live row for each thing, and changes take turns on a lock. `basedOn` in a save is the entry the page showed (409 when it is another now).
- **Routes,** sys-admins only: `GET` and `PUT /api/admin/rule-entries`, `POST …/import` (`save: false` only checks), `DELETE …/:id`. RLS is on with no policy.

## Checks

`tests/unit/rules/rulebook.test.ts`, `measures.test.ts`, `entries.test.ts`; `scripts/rule-entries-check.mjs` on the running server (who may enter, refusals, corrections, two saves at once, a CSV, what is missing); `scripts/measures-check.mjs` on the running server (the figures by hand and against Reports, late refunds, reruns, reasons, both jobs); `scripts/rulebook-check.mjs` on the running server (who may read and change, bounds, level 2 refused, owners, history, a limit kept when its owner leaves).
