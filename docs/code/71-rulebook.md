# 71 The rulebook: business limits as numbered rules

Decision D430 (#1086, epic #1085). Every limit the business runs on is a rule with a number, R1 onward, in `layers/rules/shared/utils/rulebook.ts`. People change it in System → Rules; pages, jobs and AI desks read it by its id. It builds on the settings pattern in [55](55-business-rules.md).

## Read a limit

```ts
import { ruleLimits } from '../../../rules/server/utils/rulebook'

const { partnerPercent } = await ruleLimits('R5')
```

Never write the number, and never copy it into a setting of your own. A limit that already lives in another setting stays there, and the rule names it in `kept` (R18's time to answer, R32's concierge cap): one number, one place.

## Add or change a rule

- **A new rule** takes the next number. An id is never used again, even when its rule goes.
- It needs a measure (`measure` is the series' name, `measures` the sentence people read), limits with bounds and defaults, how often it is checked, a response, a level for each breach (or `block`) and an owner. `tests/unit/rules/rulebook.test.ts` fails one without them, an id in code that isn't registered, a default that moved from the plan's, and a rule missing from the table below.
- **`built`** says what the code does today and where. Add to it when a rule starts to be enforced; `whole: true` only when that is all of it. The page's label comes from it (`rulebookState()`), so it never says something is stopped when it isn't.
- **`notSet`** marks a limit the plan names without a figure: 0 is shown as "Not set", and whatever reads it must treat it as no limit chosen, never as a limit of none.

## How it is kept

| What | Stored as | Changed by |
| --- | --- | --- |
| A rule's limits and levels | `rules.R5` | `PUT /api/admin/rulebook/R5` |
| Its owner | `rules.R5-owner` | `PUT /api/admin/rulebook/R5/owner` |
| Responses accepted unchanged before level 2 (20) | `rules.rulebook` | `PUT /api/admin/rulebook/rulebook` |

- All go through `saveRules()`: a sys-admin with two-step sign-in, a reason, the bounds, the version read (409), `setting_change`, and the event log. `GET /api/admin/rulebook` lists the rules; `GET /api/admin/rulebook/:id` gives one with its history.
- **The owner is apart** because a stored group that fails its check falls back whole to its defaults: an owner who stops being a sys-admin must not take the limits with them. They fall back to the platform's owner, the first address in `NUXT_SUPER_ADMIN_EMAILS`.
- **Level 2** is refused until `acceptedUnchanged()` reaches the number set. It answers 0 until the playbooks (#1089) count responses; they change that one function.
- These groups aren't in `server/utils/ruleGroups.ts`, so `/api/admin/rules/R5` is a 404: the rulebook's own routes are the only way in, and the only place level 2 is checked.

## The rules

Limits as the plan has them; System → Rules has today's. **Meant for** is the level the plan means each breach to reach. All start at 1, and R30 at 0.

| Rule | Name | Measure | Limits | Checked | Meant for | Today |
| --- | --- | --- | --- | --- | --- | --- |
| R1 | What we keep of what guests spend | `kept_share_30d` | Keep at least: 20%; Never under: 18% | Every day | 1, 3 | Pending a measure |
| R2 | Fixed costs against what we keep | `fixed_cost_share_quarter` | At most, in 2028: 70%; At most, from 2029: 55% | Every month | 1 | Pending a measure |
| R3 | Cash in reserve | `cash_reserve` | Keep at least: 2 months; …and of last month's guest spend: 10%; Ads pause under: 1 month | Every week | 1, 2 | Pending a measure |
| R4 | How close sales are to VAT | `vat_turnover_12m` | VAT registration at: GH₵750,000; Warn at: 60%; Warn again at: 80% | Every week | 1 | Pending a measure |
| R5 | Refunds | `refund_share_60d` | At most, overall: 1.50%; At most, for one partner: 5% | Every day | 2 | Pending a measure |
| R6 | Companies that owe us | `company_overdue` | No invoice unpaid more than: 14 days | Every day | 2 | Partly built |
| R7 | Leaning on one company | `company_concentration_12m` | One company, at most: 20% | Every month | 1 | Pending a measure |
| R8 | What a booking costs to win | `cost_to_win` | At most, of what a booking leaves us: 25%; A breach after: 7 days; A day out, until we can measure it: GH₵155; A weekend: GH₵200; A group trip: GH₵304; A company day: GH₵848; A hunt: GH₵575 | Every day | 2 | Pending a measure |
| R9 | No ads before ratings | `ads_need_ratings` | Ratings a product needs first: 5 | Each time, when a campaign starts | block | Not enforced yet |
| R10 | What offer codes give away | `codes_budget` | Budget a month: Not set | Each time, when a code is used | block | Partly built |
| R11 | Guests and companies who come back | `repeat_rate_12m` | Guests, at least: 25%; Companies, at least: 50% | Every month | 1, 3 | Pending a measure |
| R12 | Groups that bring the next organiser | `group_loop_6m` | New organisers for every 10 group trips, at least: 3 | Every month | 1 | Pending a measure |
| R13 | Every lead has a next step | `lead_next_step_age` | At most: 7 days | Every day | 3 | Pending a measure |
| R14 | Quotes go out in a day | `quote_turnaround` | Sent within: 24 hours; Tell the owner at: 20 hours | Every hour | 1 | Pending a measure |
| R15 | Enough quotes out | `quote_coverage` | Quotes out, at least this many times the target: 3; Company days wanted a month: Not set | Every week | 2, 3 | Pending a measure |
| R16 | Leaning on one partner | `partner_concentration_90d` | One partner, at most: 40% | Every week | 2 | Pending a measure |
| R17 | Nothing on sale untried | `product_on_sale` | none: yes or no | As it happens, whenever a product is published or booked | block | Blocked in code |
| R18 | Partners answer, and mostly yes | `partner_answers` | Said yes to, at least: 90% | Every day | 2 | Partly built |
| R19 | What guests rate a stop | `stop_rating_last10` | Ratings the average is of: 10; Average, at least: 45; Suggest a pause under: 40; One or two stars read within: 24 hours | Each time, when a rating comes in | 3, 2 | Pending a measure |
| R20 | Partners paid on time | `partner_paid_days` | At most: 7 days | Every week | 1 | Pending a measure |
| R21 | Work for every partner | `bookings_per_partner` | A month, at least: 2 | Every month | 1 | Pending a measure |
| R22 | What it costs to try one | `cost_per_tested_experience` | Each, at most: GH₵400; Packs right first time, at least: 90% | Every month | 1 | Pending a measure |
| R23 | Something to do in every open area | `atlas_coverage` | Found, at least: 3; Bookable, at least: 1 | Every week | 2 | Pending a measure |
| R24 | Tips get an answer | `tip_verdict_days` | At most: 7 days | Every day | 2 | Pending a measure |
| R25 | Tips worth paying for | `tip_bad_share` | Wrong or made up, at most: 15%; Rewards for one spotter a month, at most: Not set | Each time, when a tip is judged | 2 | Pending a measure |
| R26 | Every stop confirmed the day before | `stops_confirmed_by` | All confirmed by: 18:00; Call the owner at: 20:00 | Every day, at the time to confirm by | 2 | Pending a measure |
| R27 | Drivers' details on the morning | `driver_details_by` | With the guest by: 08:00; Checked at: 07:30 | Every day, at the time set | 2 | Pending a measure |
| R28 | Someone answers when it goes wrong | `incident_first_response` | Within: 15 minutes | As it happens | 2, 3 | Pending a measure |
| R29 | Ask how it was, and answer | `review_reply` | A review answered within: 48 hours | Every day | 2, 3 | Partly built |
| R30 | Gates to the next stage | `gates` | G1: paid bookings: 40; G1: company days: 4; G1: ratings: 20; G1: kept of guest spend: 20%; G2: months above break-even: 3 months; G2: partners tried in person: 25; G2: company accounts: 12; G3: sales a month: GH₵400,000; G3: run without the owner for: 30 days | Every week | 0 | Pending a measure |
| R31 | When to stop and think again | `stop_rules` | First stop date: 30 Sept 2027; …with fewer paid bookings than: 40; …or fewer company days than: 4; Second stop date: 30 Jun 2028; Any quarter keeping under: 18%; …or with cash for fewer months than: 1 month | Every week | 1 | Pending a measure |
| R32 | What AI may spend | `ai_spend` | Each other desk, a month: Not set | As it happens | 2 | Partly built |
| R33 | AI passes its tests first | `ai_tests` | Passes, at least: 95% | Each time, when a prompt or a model changes | block | Not enforced yet |
| R34 | AI uses only its own tools | `agent_actions` | none: yes or no | As it happens | block | Not enforced yet |
| R35 | Personal data stays in | `personal_data` | none: yes or no | Each time, on every send | block | Partly built |
| R36 | Leaning on one channel | `channel_dependency` | One outside channel, at most: 30%; Direct, at least: 60% | Every week | 1 | Pending a measure |
| R37 | Fixes finished on time | `capa_clocks` | Contained within: 24 hours; Cause found within: 7 days; Closed within: 30 days; Checked again at: 60 days; Late at once, at most: 5 | Every day | 1 | Pending a measure |
| R38 | Risks looked at, papers renewed | `risk_review` | Every risk reviewed in the last: 35 days; Say so before one lapses by: 30 days | Every day | 1 | Pending a measure |

## Checks

`tests/unit/rules/rulebook.test.ts`; `scripts/rulebook-check.mjs` on the running server (who may read and change, bounds, level 2 refused, owners, history, a limit kept when its owner leaves).
