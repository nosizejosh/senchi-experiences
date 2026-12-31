# 90 Channel cost: what a booking costs to win, by channel and product, and Meta's ad sets

Decisions D501 and D502 (#1097), epic #1085. The limit, the days over it and the ratings a product needs are the rules R8 and R9 ([71](71-rulebook.md)). What was spent is the entries' (D432) and Meta's. What is done about a breach is a playbook ([76](76-playbooks.md)). It is off until `rules.channel-cost` says on.

| File (in `layers/rules/`) | What it is |
| --- | --- |
| `shared/measures/channelCost.ts` | Pure: a product's contribution, what a campaign costs, the days in a row over, what nobody logged |
| `shared/utils/channelCostRules.ts` | The switch and its settings |
| `server/utils/channelCost.ts` | The log, the page, R8's parts, the morning's read, pausing and turning back on |
| `server/utils/channelCostMeta.ts` | Meta's Marketing API, and nothing else |
| `server/utils/channelCostSpend.ts` | Meta's days beside what was typed, for `liveEntries()` |
| `server/plugins/channelCost.ts` | The job `rules.channel-cost`, 06:12 Accra time, before the measures (06:37) and the playbooks' look (06:52) |
| `app/pages/…/system/channel-cost.vue`, `app/components/ChannelCost*.vue` | System → Channel cost |

## The sums

For a campaign on a day, over R8's 30 days (`LOOKS_BACK.won`), or from its start:

- **Spent:** its entries, by channel and campaign. A day it ran with nothing entered makes it null (`needs_spend`), days before its first entry too.
- **Won:** bookings by the day first paid whose source and campaign are its own (`paidBookings()`), whatever is in them.
- **What one leaves us:** the average of `keptOn()` over every booking with that product in it, over `contributionDays`; null under `leastBookings` (`few_bookings`).
- **Over:** spent is more than R8's percent of that, times the bookings won, or times one while none is. Nothing is rounded first.

`daysOver()` counts back from the day, as far as R8's days could ever be set, so raising them closes nothing. `channelCostParts()` gives `over:<campaign id>` for each campaign running that day, with R8's limits and these settings as they were on the day.

- **An unknown day before R8's days are reached makes the part null,** never a short count: `clear` would close a breach that goes on, and a week later start it again over somebody's undo.
- **Switched off, the parts say `switched_off`,** so no task starts and none that is open ends. The newest day follows the switch as it is now.
- **`workOutYesterday()`** (`measures/series.ts`) works R8 out again for yesterday when ad spend is saved or taken off, so what is typed at nine is looked at at 09:52.

A name can be logged again after it ended, for another product. Each campaign then has its own days. Spend after its last day isn't an ended campaign's: `notLogged()` lists it.

**Don't read R8's five amounts in cedis here.** They are the control room's, for a kind of trip nobody can measure yet; `channel-cost.test.ts` fails a use of them.

## Meta

`metaAds()` has four calls: `adSet()`, `adSets()`, `spend()` and `turn()`. Their shapes are from Meta's reference for [an ad set](https://developers.facebook.com/docs/marketing-api/reference/ad-campaign) and for [insights](https://developers.facebook.com/docs/marketing-api/insights), read on 31 December 2026.

- **Settings:** `NUXT_META_ADS_TOKEN` (a system user's, with `ads_read` and `ads_management` on this one ad account), `NUXT_META_ADS_ACCOUNT_ID`, and `NUXT_META_ADS_API_VERSION` when Meta retires ours (v26.0). `NUXT_META_ADS_API_BASE` is a stand-in's, on localhost and never in production.
- **Refusals** are `MetaAdsError`, whose message is ours and safe to show and keep. Never put Meta's own message in one: it can quote what we sent.
- **Pages** are asked for by the cursor, since the "next" address can carry the token. No redirect is followed.
- **Reading:** each morning to yesterday, from `readDays` before where the last read stopped. An ended campaign is read until those days are over and its last cost nothing. A failure keeps what was read, is said on the campaign (`read_problem`), and leaves the days since missing, which the control room counts. On its second day the team is told, once (`tellTeam()`).
- **An ad set logged twice:** `withMetaSpend()` gives each day to the newest campaign that has it. Under another name the older one gets 0 from then on, which is what ends it in the entries.

**The first connection, on staging.** Nothing here has been tried against Meta itself (D502).

1. Leave the playbook off. In Railway's staging, set the token and the account's number.
2. Switch Channel cost on, log a campaign and open **Name its ad set**. The list is Meta's answer to the token: a wrong one says so there.
3. Press **Read Meta now**, and compare a few days with Ads Manager. A day may differ by hours: Meta's days are in the ad account's own time zone, so choose GMT for the account.
4. Only then try a pause at level 1, on an ad set made for it.

If Meta's `status` on an ad set is ever refused, its older examples write `campaign_status`; the read-back in `turn()` is what catches a change that didn't take.

## The playbook's action

`pause_ad_set`, on the fixed list. `pauseAdsReady()` looks and says; `byHand` in its answer makes the run a level 1 task whatever the rule's level (`start()` in `run.ts`). `pauseAds()` keeps the ad set in the run's `before` ahead of the change, so a stop half way finds what it did, and lets it go when Meta surely changed nothing (`MetaAdsError.unchanged`). `resumeAds()` turns on only what the app turned off, and not while another run holds it too. A person who read that only they can pause it, and says it is done, is believed; the app never says so by itself, and it doesn't count towards level 2.

## Routes

Sys-admins only: 401 signed out, 403 to anyone else.

| Route | What |
| --- | --- |
| `GET /api/admin/channel-cost` | The page: by channel and product, running, ended, spent and not logged; whether Meta is connected |
| `POST …/campaigns` | Log one (201). 409 while R9 refuses its product, or the name or ad set is taken |
| `PATCH …/campaigns/:id` | Name its ad set. 409 once Meta's spend was read for another |
| `POST …/campaigns/:id/end` | Its last day. It stops nothing at Meta |
| `GET …/ad-sets` | Our ad account's ad sets, from Meta |
| `POST …/read` | Read Meta now: 202 with the job |
| `GET`, `PUT /api/admin/rules/channel-cost` | The switch and settings |

## Checks

`tests/unit/rules/channel-cost.test.ts` (the sums, the seventh day, the adapter); "only the email driver…" and "what the app may do by itself" in `one-way-doors.test.ts`; `scripts/channel-cost-check.mjs` on the running server with a stand-in Meta on port 4022 (the refusals, the limit moving with the product, each level, a pause that didn't take, a stop half way, the token nowhere). Started without the token, it checks typed spend alone.
