# 92 Spotters' tips

Decisions D507 to D509 (#1110) and D539 (#1375). The files are `tip*` in `layers/field/`; the tables are in `server/database/schema/tips.ts`. The manual page is [92 Tips](../manual/92-tips.md), the test plan `docs/test-plans/tips.md`.

**Three switches, all off:** Take tips on WhatsApp, Rewards in cash, and Say when our answer is late (`TIP_RULES`, `rules.tips`). WhatsApp must be on too ([58](58-whatsapp.md)).

## A tip's life

```
"TIP Adukrom kente" ──takeTip()──▶ tip (asking: kind ▶ place ▶ contact)
                                     │ the kind is known: enterTip()
                                     ▼
                               atlas_entry, heard of: a name and a kind
                                     │ a sys-admin answers: answerFor()
        ┌───────────────┬────────────┴──────┬────────────────────┐
       new             own              duplicate              wrong
   pin and phone   pin and phone     merged with the       the entry goes
   on the entry    on the entry        one we knew
        │
        ▼ runTips(), hourly and after each answer
   tip_reward: new ▶ live ▶ booked   (a partner's: partner ▶ booked)
        │ waiting ▶ card, or cash ▶ a payout
```

## Tables

| Table | What |
| --- | --- |
| `tip_spotter` | Who sends tips: their number, its keyed hash, the "Found by" name, and the affiliate they are paid as. Forgotten, all four are null |
| `tip` | A name, what it is, a pin, a photo, the business's phone until our answer, the partner who sent it, our answer, whether the phone was the spotter's own (`own_number`, seen at the first answer), and the day the business was told. `message_key` is Meta's id, so a notice that comes twice is one tip |
| `tip_reward` | One for each tip and thing that came of it: the amount copied when earned, `state` waiting, card, cash or lapsed, and why it `waits`. Unique on tip and `what`, and on `about` (the product or the scout's prospect) and `what` |

Row-level security is on with no policy: only the server reads them.

## A message comes in: `tipInbound.ts`

`storeNotices()` calls `takeTip()` after STOP and a duty tap, and before a partner's tap or a guest's chat. Null means it isn't about a tip, and everything after is as it was. While tips are off it is always null.

- **The tip is written there and then.** The stored notice (`type: 'tip'`) says which tip and what to answer: no number, no name and no place.
- **`readTipWords()`** (`shared/utils/tips.ts`, pure) reads TIP, MY TIPS and FOUND BY. "Tip the driver?" is a question and stays a chat. `tipName()` cuts everything after the first comma, stop, bracket or dash; whoever answers cuts the rest (`name` in the answer).
- **A pin, a photo or a contact card** is taken for `askHours` after the last question. Once nothing is asked, only what the tip hasn't got, and only while nothing else has been said in the chat. Loose words are a number only when that is what we asked for. Anything else in between is an ordinary chat.
- **`answerTip()`** is the job: it fetches the photo, draws it again (`drawFieldPhoto()`), makes the atlas entry and answers once.

## Our answer: `tips.ts`

**The order of locks, everywhere:** tips, `lockRewards()`, then the atlas or a spotter. `answerFor()` and `forgetSpotters()` keep it; the payout list's lock comes before all of them. Merging and separating are transactions of their own in the atlas, so they come first and can be done twice. An answer is refused (409) once anything was given for it, or when the tip changed since it was read, and (422) as new when the number on it is the spotter's own.

**The words said first** are `heardWords()`. They come with a contact wherever one is opened (`heardBy()`): the tip, the atlas entry, the scout's prospect, and the script of our call. A call that was answered counts as told.

**A new way for a business to be rung** calls `heardBy()` and shows what it says.

## What is earned and given: `tipRewards.ts`

`runTips()` has five steps, each safe to run twice: `unearn()`, `earn()`, `give()`, `tellNews()`, `tellLate()`. It runs at 41 past each hour and after each answer, inside the reminders' hours.

- **unearn** takes off a first booking's reward that still waits when all its money has gone back. With a refund on its way, `give()` passes it by.
- **earn** takes each amount from `amountsNow()`: the tips' settings, and for a partner who brings another the scout's fee, `SCOUT_PAY_RULES.partnerPesewas`, also while scouts' pay is off (#1373). It reads what is true now, for the first tip of each experience, and only when no report of it is older than the tip. `live` and `booked` need a product made after the tip came in. `booked` uses the referrals' own `TRIP_DONE` and `TRIP_KEPT`, and waits while a refund is on its way.
- **give** goes oldest first through `shareTips()` (pure), under one lock, and issues with `issueRewardCard()` in `referrals.ts`: the one place a card nobody paid for is made.
- **tellNews** claims each piece of news in `message_log` (`tip_news`), so it goes once. After a STOP none goes, nor a card's text: its page is in MY TIPS.
- **tellLate** (`tipLate.ts`, D539) tells a spotter that our answer is late, while **Say when our answer is late** is on and R24 has its days. Tips one spotter sent on one day are one message, `tip_late` in `message_log` by the id of that day's first tip, whatever was answered since, so it goes once. `isLateNews()` (pure) says when: from the day after R24's last day, for `LATE_NEWS_DAYS`. The limit is `ruleLimitsOn('R24', day)`, what `askWords()` told them, so a tip with `asking` set, which was told none, is left out. Nothing goes until `templateStatuses()` says that `tip_late` is approved; not knowing is no. The text that covers one not delivered names no place, is looked at again in `numberFor()` and goes only while one of them still waits.

**A new thing to reward** is a line in `TIP_EARNS` and `tipEarned()`, a setting in `TIP_RULES`, a line in `amountsNow()` and in `newsWords()`, and a migration for the check on `tip_reward.what`.

## Cash: `tipPayouts.ts`

`addTipRewards()` runs in every build of the payout list, before withholding is worked out. The payout is the platform organisation's own, to an `affiliate`, so tax and the year's threshold are the list's own ([38](38-payouts.md)). It is never a tour organiser's row or a scout's (`canBePaid`, #1407): a scout's payout is added up from their pay alone. `POST /api/admin/tips/payouts/:id/paid` is `markPaid()` with one more check: cash is on, and the payout has a tip on it.

**On the payee's statement (#1374):** `affiliateStatement()` adds `tipStatementRows()`: each reward on one of this organisation's payouts to them, by the day it was given, with the payout's own state and reference. It goes by the payout's payee, not the spotter's now. One no list has taken isn't on it, as it may still be trip credit. The payees are on the platform's list to choose from, and a partner that is the payee finds the month on **Your money**.

Cash switched off: a reward the list hasn't taken is trip credit at the next look. One on a payout nobody has paid comes off it at the next build, and is then trip credit too; a payout with nothing left on it is deleted.

Rewards aren't in Reports' partner money: they are 82Brands' cost, not a partner's share.

## The measures: `tipMeasure.ts`

`tipVerdictParts()` (R24) and `tipShareParts()` (R25) answer `layers/rules/server/measures/work.ts` (D509). `tipsBehind()` is what the control room lists behind a figure.

## Routes (sys-admins)

| Route | What |
| --- | --- |
| `GET /api/admin/tips` | what waits, what was answered, the spotters and their cash; never a number |
| `GET /api/admin/tips/:id`, `GET …/photo` | one tip, what it might be of what we know, its photo |
| `POST …/:id/contact` | the business's phone, written down first |
| `POST …/:id/answer` `{ verdict, category?, into?, spoke? }` | our answer; two-step sign-in |
| `POST …/:id/told` | they were told how we heard of them |
| `PUT /api/admin/tips/spotters/:id` `{ payeeId }` | cash as this affiliate, or trip credit; two-step sign-in |
| `POST /api/admin/tips/payouts/:id/paid` `{ reference, expectPesewas }` | sent by hand; two-step sign-in |

## Forgetting

`forgetSpotters()` is called by System → Guests and data (find, copy and forget know tips) and at night by `clearOldTips()`, which deletes old photos too. The number goes from the atlas entries tips made, too (`forgetTipPhones()`), and a business is found there by it. A reward still waiting lapses, and cash no list has taken. One already on a payout stays there.

## What happened

`trace()` writes `tip.received`, `.answered`, `.business_told`, `.contact_opened`, `.earned`, `.reward_given`, `.reward_listed`, `.reward_unlisted`, `.payee_set` and `.spotter_forgotten`: ids, answers and amounts. Never a number, a name or a word anybody wrote.

## Checks

`tests/unit/field/tips.test.ts`; the hard blocks in `tests/unit/platform/one-way-doors.test.ts`; `scripts/tips-check.mjs` (smoke, people group: its own server with stand-ins for Meta and Arkesel, every state above, the pages with axe; `SHOTS=<folder>` keeps pictures); `scripts/rls-cross-tenant.mjs`.
