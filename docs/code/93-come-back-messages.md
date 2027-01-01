# 93 Come-back messages: who is due one, the first yes, and what stops one

Decisions D510, D511 (#1099) and D542 (#1331). Three rules write to guests who agreed to offers: a year after an anniversary or birthday trip, eleven months after a company's day, ninety days after a first trip, each by default. They are playbooks of R11 ([76](76-playbooks.md)), sent by WhatsApp alone ([58](58-whatsapp.md)), all off until switched on. For people: [the manual](../manual/35-whatsapp.md#come-back-messages).

| File, in `layers/messaging/` | What it is |
| --- | --- |
| `shared/utils/comeBackRules.ts` | The three, as data (`COME_BACKS`), and their settings (`COME_BACK_RULES`) |
| `shared/utils/comeBackMessage.ts` | The template filled in; whether ticked words name WhatsApp |
| `server/utils/comeBackDue.ts` | **The only place that picks who.** `agreedAndDue()` is the query; `comeBacksDue()` takes off who was told this year, replied, said STOP or was passed over |
| `server/utils/comeBackSend.ts` | What the playbook's action does: `comeBackReady()`, `queueComeBacks()`, `stopComeBacks()`, `comeBackFirstWaits()`; the job, `sendComeBacks()`; a reply, `noteComeBackReply()` |

## The yes

`agreedAndDue()` takes the latest answer about offers from the booking's number, from two places:

| Where they said it | Kept in |
| --- | --- |
| A "Tell me when" sign-up | `interest_signup.consent_offers`, `consent_at`, `consent_wording` |
| The box on the Book sheet (#1331, D542) | `booking.offers_agreed`, `offers_at`, `offers_wording`, `offers_version` |

- `offersSaid()` (`submitBooking.ts`) decides what a booking keeps: null where nobody was asked, and then it says nothing here. On a retry `replay()` keeps the latest answer.
- A list's no counts from `interest_signup.received_at`, our clock; its yes from `consent_at`, the phone's.
- Forgetting a guest takes every yes off their number, whatever they were searched by (`anonymise()`).
- An empty box is a no, and takes back an earlier yes from either place. In the same instant, a no wins.
- The sentence is `OFFERS_AT_BOOKING` (`wording.ts`). It has to name WhatsApp (`agreedToWhatsApp()`), and it is part of `PRIVACY_VERSION`.
- **A new place to say yes** is another line in that query, with its own date and words, in `comeBackDue.ts` and nowhere else.

## From due to sent

1. Each hour the playbooks' look works out `come_backs_due`: how many each rule is due, by its name. More than none starts a run.
2. **The run is at level 3 while the rule's first is still to go** (`firstWaits`, asked by the runner and again by `perform()`), else at R11's level. `comeBackReady()` says how many and the words, and seals the trips' ids into the approval.
3. **Acting only claims.** `claimComeBack()` is one `insert … on conflict (rule, person_hash) do update … where` that is refused inside a year, after a reply, or while one waits. All of a run's in one transaction. Under a yes, only the trips it was shown.
4. **`sendComeBacks()`** runs last in WhatsApp's minute job, on its own, in the day's hours. For each: it hadn't gone already (`mayHaveGone()`), its switch is on, it was asked for in the last 7 days, `agreedAndDue()` still gives it (all but the wait, which it had passed when it was claimed), no STOP, no reply. Then `sendTemplate()`, which claims `message_log` and asks the outbox. `kind` is `come_back`, `subject` the row and the day it was due.
5. Nothing is claimed while the rule's switch is off, whoever says yes. A task pressed while its rule's first is still to come goes to the inbox (`acceptRun()`).
6. The run is over as soon as it is answered (`overOnceAnswered`): somebody due the next hour is a run of their own.

| `come_back.state` | What ends it |
| --- | --- |
| `waiting` | The job: sent, held, failed or dropped. Meta saying to slow down leaves it for ten minutes later. WhatsApp off leaves it; back on, one asked for more than 7 days ago is dropped |
| `sent` | Meta took it. `message_log` has what became of it after. Not delivered is still this year's |
| `held` | The outbox kept it back. It doesn't open the door |
| `failed` | Meta refused it for good |
| `dropped` | Undone, switched off, or no longer theirs to get |

A year on, the same row is claimed again; `sent_at` keeps the last that left.

## Add a rule

A key in `COME_BACK_KEYS` and a row in `COME_BACKS`, whose trip it is about in `about()` and its wait in `after()` (`comeBackDue.ts`), a template, and a playbook on R11 whose `part` is the key. Everything else, the yes to offers among it, is the same for all.

## Fixed, never a setting

Once a year a person a rule; only with a dated yes to offers from that number; the end after a reply; the first of each rule under a yes; funeral weekends left out. `NUXT_MESSAGES_LIVE` decides whether anything leaves (D88).

## The table

`come_back` (`server/database/schema/messaging.ts`): 82Brands' own, RLS on with no policy. A keyed hash (`contactHash()`), never a number. `forgetComeBacks()` deletes a guest's rows, but for a reply, which stays without its trip.

## Checks

`tests/unit/messaging/come-backs.test.ts`; "come-back messages go only to guests who agreed to offers" in `one-way-doors.test.ts`; `scripts/come-back-check.mjs` with a stand-in Meta: who is skipped, the first yes and ways round it, once a year, replies, what stops one half way, a decline, a guest's copy and forgetting.

## Not yet

- Somebody who hides their number: a STOP or a reply counts for the number we wrote to once a notice has linked it to Meta's id ([58](58-whatsapp.md#somebody-who-hides-their-number-1350-d520), D520), or when it quotes our message.
- Meta sending marketing templates through its own limits: one it won't deliver shows in `message_log`, and nothing tells a person.
