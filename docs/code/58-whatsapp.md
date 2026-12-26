# 58 WhatsApp: templates, partners' Yes and No, and chats (#43, #507, #61, D299 to D302, D339)

Messages by Meta's WhatsApp Cloud API, called directly. It ships **off**: until `NUXT_WHATSAPP_ENABLED=true` and the four settings after it are there, no code path here sends, the webhook answers 404, no job runs but the 30-day clear-out and the openings (below), and messages go by SMS and email exactly as before. Switching it on: [the manual](../manual/35-whatsapp.md).

## Settings

| Setting | What |
| --- | --- |
| `NUXT_WHATSAPP_ENABLED` | `true` switches it on, with all of the next four |
| `NUXT_WHATSAPP_ACCESS_TOKEN` | A system user's permanent token |
| `NUXT_WHATSAPP_PHONE_NUMBER_ID` | Meta's id for the number, not the number |
| `NUXT_WHATSAPP_APP_SECRET` | Checks that a notice came from Meta |
| `NUXT_WHATSAPP_VERIFY_TOKEN` | Our own words, 16 or more, for Meta's set-up call |
| `NUXT_PUBLIC_BRAND_NAME` | The platform's name, in every message (#884): WhatsApp stays off without it, rather than send the code's own |
| `NUXT_WHATSAPP_BUSINESS_ACCOUNT_ID` | Only to submit templates and read their state |
| `NUXT_WHATSAPP_API_VERSION` | `v25.0` by default |
| `NUXT_WHATSAPP_API_BASE` | Tests only: a stand-in on localhost, ignored when messages are live or in production |
| `NUXT_ATTENTION_PHONES` | The team's own numbers for alerts, comma separated, five at most (#715). Works by text with WhatsApp off; empty, alerts go by email alone |
| `NUXT_CONCIERGE_WHATSAPP_ENABLED` | The concierge answers guests who write in (D302); its own switch, off by default |

## Sending (D299)

- **`sendWhatsApp()`** (`server/utils/whatsapp.ts`) is the only code that calls Meta. The outbox comes first (D88): unless messages are live, only the allowlist's numbers are sent to. It answers `sent`, `held`, `no_address`, `not_configured`, `failed` (with Meta's code, and whether to try again) or `unclear` (no answer or a 5xx: it may have gone, so it is never sent again blindly).
- **`sendTemplate()`** (`server/utils/messageLog.ts`) claims a `message_log` row (unique kind, subject and channel) before it sends, so a message goes once however often its job runs. The row holds the outcome, Meta's id and a keyed hash of the number, never the number.
- **One text covers it.** Refused at once: `notifyGuest()` goes on to SMS. After that `coverBySms()` sends the text kept in `cover_text`, once, to the same number if the booking still has it: on a `failed` status; when the answer was unclear and Meta says nothing for 10 minutes; and when Meta took the message but hasn't delivered it (a phone with no data), after 30 minutes for an ask, weather news, an alert or the morning message (`URGENT_KINDS`) and 12 hours, in the day's hours, for the rest. Both waits are settings and those are the defaults. A text Arkesel clearly refuses keeps its words and is tried again, less and less often. An ask already answered or out of time gets no text. The kept words are cleared when it is delivered or covered, or after two days. Templates tell Meta to drop what it can't deliver in 12 hours (1 for urgent ones).
- **`notifyGuest()`** (`server/utils/notify.ts`, D148) keeps its order: WhatsApp, SMS if that didn't reach, email as the copy. Receipts, split reminders and weather messages keep their own ledgers for SMS and email; WhatsApp's is always `message_log`. A ledger whose job looks for work in it also implements `noteWhatsApp()`, called once WhatsApp has the message and the other channels have had their turn (weather messages, #817, D349); without it the job takes the message up again every run.
- **STOP** keeps a keyed hash in `whatsapp_stop`; from then on WhatsApp is skipped for that number and texts and emails carry on. **START** removes it.

## Templates

Every template says the platform's name (Josh, 25 Dec 2026, D355), written `{{name}}` below. It goes to Meta as one more value, numbered with the others in the order they are read, so a rename needs no template approved again; `template()` fills it in and callers don't pass it. The one exception is `plan_code`: Meta writes a code's words itself. Set the number's **display name** to `NUXT_PUBLIC_BRAND_NAME` as well, before the templates go for approval: Meta shows it above every message. The texts that stand in for them start with the short form.

Written once in `layers/messaging/shared/utils/templates.ts`, all in English and of Meta's `UTILITY` kind, but for `occasion_open` (marketing) and `plan_code` (authentication). System → Reminders shows each with Meta's word on it; **Send to Meta for approval** (two-step sign-in, a confirm) submits those Meta doesn't have. To change the words of one already approved, give it a new name: Meta approves words. A unit test keeps this list in step.

| Name | To | Words | When |
| --- | --- | --- | --- |
| `payment_receipt` | guest | Your {{name}} payment is in: {{1}} for your booking {{2}}, with payment reference {{3}}. {{4}} It was sold by {{5}}. Thank you. | A payment is verified with Paystack |
| `refund_receipt` | guest | Your {{name}} refund is on its way: {{1}} for booking {{2}}, to the account that paid {{3}}. It can take a few working days to arrive. | A refund is processed |
| `split_reminder` | guest | Your share for the group's {{name}} trip on {{1}} is {{2}}, to pay by {{3}}. {{4}} Pay it on the group's page, by mobile money or card. | A share of a split booking is waiting, or an organiser taps Remind |
| `weather_update` | guest | News about the weather and your {{name}} booking {{1}}: {{2}} The details, and what you can do, are on your booking page. | The forecast crosses a stop's line, a partner answers a move, or a weather change takes a step |
| `booking_received` | guest | We have your {{name}} booking {{1}}: {{2}} on {{3}}, for {{4}}. {{5}} We'll write again as soon as it is settled. | A quote is asked for, or a paid booking waits for a partner's yes |
| `booking_confirmed` | guest | You're booked with {{name}}: {{1}} on {{2}}, for {{3}}. {{4}} Your booking is {{5}}, and its page has the plan and directions. | A booking is confirmed |
| `booking_cancelled` | guest | I'm sorry: your {{name}} booking {{1}}, {{2}} on {{3}}, can't go ahead, because a partner couldn't confirm it. Everything you paid is being refunded. You can plan another day whenever you like. | A partner said no, or didn't answer in time |
| `quote_ready` | guest | Your {{name}} quote for {{1}} on {{2}}, for {{3}}, is {{4}}. {{5}} Every stop and its price is on your booking page. | Staff send a quote |
| `booking_details` | guest | Here is your {{name}} booking {{1}}: {{2}} on {{3}}, for {{4}}. {{5}} The plan and everything else are on your booking page. | Staff send a booking again |
| `balance_due` | guest | The rest of your {{name}} booking {{1}}, {{2}}, is due {{3}}. Pay it on your booking page, by mobile money or card, to keep your day. | Before a balance is due (3 days by default), and on the day |
| `trip_reminder` | guest | Your {{name}} trip is coming up: {{1}} on {{2}}. {{3}} Your booking is {{4}}, and its page has the plan, directions and the weather. | Twice before a trip: 7 and 2 days by default |
| `trip_today` | guest | Today is the day: {{1}}. {{2}} Your {{name}} booking is {{3}}: follow the day on its page. | The morning of the trip, with the driver's number when there is a pick-up |
| `review_request` | guest | Thank you for travelling with {{name}} on {{1}}. How was it? Reply here with a few words, good or bad: a person reads every one. | After a trip: the day after by default |
| `partner_ask` | partner | A {{name}} guest has paid for {{1}}, {{2}}, {{3}}. {{4}} Please answer by {{5}}, Ghana time: no answer by then counts as no, and the guest is refunded. This is booking {{6}}; tap Yes or No. | A guest has paid for a stop the partner must confirm |
| `partner_booking` | partner | New {{name}} booking, already confirmed: {{1}}, {{2}}, {{3}}. {{4}} This is booking {{5}}; there is nothing for you to answer. | A guest has paid for a stop that is confirmed at once |
| `partner_reconfirm` | partner | Coming up from {{name}}: {{1}}, {{2}}, {{3}}. {{4}} This is booking {{5}}. If anything is in the way, tell us now on {{6}}, so we can look after the guest. | Before the stop starts: 24 hours by default |
| `partner_cancelled` | partner | A {{name}} booking is cancelled: {{1}}, {{2}}, booking {{3}}. The guests won't be coming, so please let their places go. | A booking the partner was told about is cancelled |
| `occasion_open` | guest | You asked {{name}} to tell you: {{1}} is open to book. Pick your day and see the price at once. This is the only message we'll send you about it. | An occasion someone asked to hear about can be booked |
| `plan_code` | guest | *{{1}}* is your verification code. For your security, do not share this code. | Someone starts or joins a shared plan |
| `partner_move` | partner | Because of the forecast, a {{name}} guest asks to move {{1}} on {{2}} from {{3}} to {{4}}. {{5}} This is booking {{6}}. Nothing changes unless you say yes: tap Yes or No. | A guest asks to move a stop to another departure the same day, for the weather |
| `partner_change` | partner | Because of the forecast, a {{name}} guest asks for {{1}}. {{2}} This is booking {{3}}. Nothing changes until everyone involved says yes: tap Yes or No. | A guest asks for the next day, one more night or an indoor stop instead, for the weather |
| `team_alert` | team | An alert from {{name}}: {{1}}. {{2}} Open it to see what to do next. | Money needs a person, something on Today turns red, a partner's licence runs out or an occasion loses a product |

## Messages that came with WhatsApp (D300)

`runNotices()` (`layers/messaging/server/utils/notices.ts`) runs each minute, only while WhatsApp is on. Received, confirmed and cancelled are read from the booking's audit rows of the last two hours, so the money code sends nothing itself and switching on never writes about old bookings. A partner's no, or no answer, brings the guest `booking_cancelled`. The rest go by date, inside the push reminders' hours: two trip reminders, the balance (not split bookings, D218, nor a company's credit, D254), How was it? (WhatsApp only), and a partner's reminder before the stop. The morning message, with the driver's number, goes from 08:00, or 90 minutes before the day starts when that is earlier (defaults). Each part runs on its own, so trouble in one doesn't stop the others. A guest's fall back to SMS with the email as the copy (not How was it?); a partner's to SMS only, so a partner with no business number hears of an ask by email (D168) and of nothing else. The days and hours are settings: System → Reminders → **WhatsApp messages** (`messageRules.ts`, D267).

## The webhook

`GET /api/whatsapp/webhook` answers Meta's set-up call when the verify token matches. `POST` checks `X-Hub-Signature-256` over the raw body, ignores any other number's notices, stores each once in `whatsapp_event` by Meta's id, and answers 200; the jobs `whatsapp.event` (delivery, partners) and `whatsapp.chat` (guests) do the work, and a failure is tried five times. A stored notice has no number in it, and its words (contact details taken out first) are cleared once used.

Someone who hides their number arrives with Meta's id for them (`from_user_id`) and no `from`; chats answer to that id. A partner is known only by number.

## Partners' Yes and No (#507, D301)

The ask (`partner_ask`) has **Yes**, **No** and a link. A tap counts only from the partner's business number (`partner_profile.whatsapp_contact`), and only for that partner's own stop. It goes through `answerAsPartner()`, the same function as their Home: after payment, before the deadline, under the booking's lock, audited `through: "whatsapp"`. **No** asks for one of the reasons in a list, then says what it does (the whole booking is cancelled and refunded in full) and needs a second tap. Typed words never answer an ask: they get the page's link and go to a person. When a tap arrives without its button (WhatsApp Web can lose it), the reply is the page's link. While WhatsApp is on, a host changes a partner's number only with two-step sign-in, since that number can refund a guest. The setting **A partner's Yes or No in WhatsApp** turns the buttons into a link.

## Chats (#61, D302)

- A guest's words go to `answerGuest()`: a person if one has the chat, if they ask for one, or if the concierge is off; else `conciergeWhatsAppTurn()` ([53](53-concierge.md)), under the same monthly cap and limits, with each reply counted at Meta's rate from System → Concierge. Before the first answer in a chat a fixed line says an AI answers, whose and in which country, and how to get a person (D239). Every line carries its notice's id, so a job run again after a crash says nothing twice.
- A person gets it after two misses in a row (a setting), at a limit, or on an error. It shows on the host's Today and Inbox, and their owners and admins get one email with the link and no words of the guest's; another when the guest writes again and still waits, once an hour at most by default.
- **Inbox** (`layers/inbox`): the host's owners and admins, and sys-admins, read the chat and reply for 24 hours after the guest's last message (Meta's rule for words outside a template), never after a STOP. The list shows no words or numbers; opening a chat and replying are audited, without the words.
- `whatsapp_chat` holds the number, up to 60 messages (contact details taken out) and who has it. It is deleted 30 days after the last message, and with the concierge's record of it when the guest asks to be forgotten, and is in the copy of what we hold.

## Tables

`message_log`, `whatsapp_chat`, `whatsapp_event`, `whatsapp_stop` (`server/database/schema/messaging.ts`, migrations 0095 and 0114): RLS on with no policies, so only the server reads them.

## Checks

`tests/unit/platform/whatsapp.test.ts`, `tests/unit/platform/notify.test.ts`, `tests/unit/messaging/messages.test.ts`; the smoke step "WhatsApp, end to end with a stand-in Meta": `scripts/whatsapp-check.mjs` starts its own server with WhatsApp on, with stand-ins for Meta (port 4014), Paystack, Arkesel and the model. The rest of the smoke test runs with it off, which is the proof that nothing changes until it is on.

## Openings, codes, weather and alerts (#715, D339)

- **An occasion opens:** `tellOpenings()` (`layers/messaging/server/utils/openings.ts`, queue `occasions.opened`, every minute, with WhatsApp on or off). It keeps `theme.opened_at`, and tells who asked before it through `notifyGuest()`. An occasion with something off sale isn't open. A text goes only to someone whose ticked words name texts (`agreedToTexts()`); one that covers a message not delivered waits for the sweep, which checks everything again. Its hard blocks are in [35](35-one-way-doors.md).
- **A shared plan's code:** `sendJoinCode()` (`layers/groups/server/utils/groupData.ts`) calls `sendWhatsApp()` itself: a code never goes in `message_log`. `codeCover.ts` holds it in memory while it works, to text it if Meta says it wasn't delivered. Meta writes an authentication template's words; ours is only the code.
- **Weather moves and changes:** `notifyPartnerMoves()` and `notifyChangeAsks()` send with `sendToPhone()`; `answerWeatherTap()` answers the tap with `answerMove()` or `answerChange()`. A move's button carries when it was asked. The host's **A partner's Yes or No** setting applies here too. The guest's own weather news that Meta put off, with no text to cover it, is tried again every 10 minutes (`dueAgain()`, `takeAgain()` and `tellWarningsAgain()` in `weatherPlans.ts`, D362; `scripts/weather-whatsapp-check.mjs`).
- **Alerts:** `alertTeam()` (`server/utils/teamAlert.ts`) sends to `NUXT_ATTENTION_PHONES`, keyed like the alert's email, so a refused email tried again repeats nothing (when another item has joined it since, the message for both is new).
- **`sendToPhone()`** (`messageLog.ts`) is one message to a phone: WhatsApp, else one text, both claimed in `message_log`. A message about no booking has no `booking_id` or `audience` there.

## Not yet

The blind model test on the WhatsApp instructions: #716.

## Meta's rules this relies on

- [Webhook signatures and payloads](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview), [business-scoped user ids](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-scoped-user-ids), [error codes](https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes), [pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing) (read 24 Dec 2026).Every template says the platform's name (Josh, 25 Dec 2026, D355), written `{{name}}` below. It goes to Meta as one more value, numbered with the others in the order they are read, so a rename needs no template approved again; `template()` fills it in and callers don't pass it. The one exception is `plan_code`: Meta writes a code's words itself. Set the number's **display name** to `NUXT_PUBLIC_BRAND_NAME` as well, before the templates go for approval: Meta shows it above every message. The texts that stand in for them start with the short form.

Written once in `layers/messaging/shared/utils/templates.ts`, all in English and of Meta's `UTILITY` kind, but for `occasion_open` (marketing) and `plan_code` (authentication). System → Reminders shows each with Meta's word on it; **Send to Meta for approval** (two-step sign-in, a confirm) submits those Meta doesn't have. To change the words of one already approved, give it a new name: Meta approves words. A unit test keeps this list in step.

| Name | To | Words | When |
| --- | --- | --- | --- |
| `payment_receipt` | guest | Your {{name}} payment is in: {{1}} for your booking {{2}}, with payment reference {{3}}. {{4}} It was sold by {{5}}. Thank you. | A payment is verified with Paystack |
| `refund_receipt` | guest | Your {{name}} refund is on its way: {{1}} for booking {{2}}, to the account that paid {{3}}. It can take a few working days to arrive. | A refund is processed |
| `split_reminder` | guest | Your share for the group's {{name}} trip on {{1}} is {{2}}, to pay by {{3}}. {{4}} Pay it on the group's page, by mobile money or card. | A share of a split booking is waiting, or an organiser taps Remind |
| `weather_update` | guest | News about the weather and your {{name}} booking {{1}}: {{2}} The details, and what you can do, are on your booking page. | The forecast crosses a stop's line, a partner answers a move, or a weather change takes a step |
| `booking_received` | guest | We have your {{name}} booking {{1}}: {{2}} on {{3}}, for {{4}}. {{5}} We'll write again as soon as it is settled. | A quote is asked for, or a paid booking waits for a partner's yes |
| `booking_confirmed` | guest | You're booked with {{name}}: {{1}} on {{2}}, for {{3}}. {{4}} Your booking is {{5}}, and its page has the plan and directions. | A booking is confirmed |
| `booking_cancelled` | guest | I'm sorry: your {{name}} booking {{1}}, {{2}} on {{3}}, can't go ahead, because a partner couldn't confirm it. Everything you paid is being refunded. You can plan another day whenever you like. | A partner said no, or didn't answer in time |
| `quote_ready` | guest | Your {{name}} quote for {{1}} on {{2}}, for {{3}}, is {{4}}. {{5}} Every stop and its price is on your booking page. | Staff send a quote |
| `booking_details` | guest | Here is your {{name}} booking {{1}}: {{2}} on {{3}}, for {{4}}. {{5}} The plan and everything else are on your booking page. | Staff send a booking again |
| `balance_due` | guest | The rest of your {{name}} booking {{1}}, {{2}}, is due {{3}}. Pay it on your booking page, by mobile money or card, to keep your day. | Before a balance is due (3 days by default), and on the day |
| `trip_reminder` | guest | Your {{name}} trip is coming up: {{1}} on {{2}}. {{3}} Your booking is {{4}}, and its page has the plan, directions and the weather. | Twice before a trip: 7 and 2 days by default |
| `trip_today` | guest | Today is the day: {{1}}. {{2}} Your {{name}} booking is {{3}}: follow the day on its page. | The morning of the trip, with the driver's number when there is a pick-up |
| `review_request` | guest | Thank you for travelling with {{name}} on {{1}}. How was it? Reply here with a few words, good or bad: a person reads every one. | After a trip: the day after by default |
| `partner_ask` | partner | A {{name}} guest has paid for {{1}}, {{2}}, {{3}}. {{4}} Please answer by {{5}}, Ghana time: no answer by then counts as no, and the guest is refunded. This is booking {{6}}; tap Yes or No. | A guest has paid for a stop the partner must confirm |
| `partner_booking` | partner | New {{name}} booking, already confirmed: {{1}}, {{2}}, {{3}}. {{4}} This is booking {{5}}; there is nothing for you to answer. | A guest has paid for a stop that is confirmed at once |
| `partner_reconfirm` | partner | Coming up from {{name}}: {{1}}, {{2}}, {{3}}. {{4}} This is booking {{5}}. If anything is in the way, tell us now on {{6}}, so we can look after the guest. | Before the stop starts: 24 hours by default |
| `partner_cancelled` | partner | A {{name}} booking is cancelled: {{1}}, {{2}}, booking {{3}}. The guests won't be coming, so please let their places go. | A booking the partner was told about is cancelled |
| `occasion_open` | guest | You asked {{name}} to tell you: {{1}} is open to book. Pick your day and see the price at once. This is the only message we'll send you about it. | An occasion someone asked to hear about can be booked |
| `plan_code` | guest | *{{1}}* is your verification code. For your security, do not share this code. | Someone starts or joins a shared plan |
| `partner_move` | partner | Because of the forecast, a {{name}} guest asks to move {{1}} on {{2}} from {{3}} to {{4}}. {{5}} This is booking {{6}}. Nothing changes unless you say yes: tap Yes or No. | A guest asks to move a stop to another departure the same day, for the weather |
| `partner_change` | partner | Because of the forecast, a {{name}} guest asks for {{1}}. {{2}} This is booking {{3}}. Nothing changes until everyone involved says yes: tap Yes or No. | A guest asks for the next day, one more night or an indoor stop instead, for the weather |
| `team_alert` | team | An alert from {{name}}: {{1}}. {{2}} Open it to see what to do next. | Money needs a person, something on Today turns red, a partner's licence runs out or an occasion loses a product |

## Messages that came with WhatsApp (D300)

`runNotices()` (`layers/messaging/server/utils/notices.ts`) runs each minute, only while WhatsApp is on. Received, confirmed and cancelled are read from the booking's audit rows of the last two hours, so the money code sends nothing itself and switching on never writes about old bookings. A partner's no, or no answer, brings the guest `booking_cancelled`. The rest go by date, inside the push reminders' hours: two trip reminders, the balance (not split bookings, D218, nor a company's credit, D254), How was it? (WhatsApp only), and a partner's reminder before the stop. The morning message, with the driver's number, goes from 08:00, or 90 minutes before the day starts when that is earlier (defaults). Each part runs on its own, so trouble in one doesn't stop the others. A guest's fall back to SMS with the email as the copy (not How was it?); a partner's to SMS only, so a partner with no business number hears of an ask by email (D168) and of nothing else. The days and hours are settings: System → Reminders → **WhatsApp messages** (`messageRules.ts`, D267).

## The webhook

`GET /api/whatsapp/webhook` answers Meta's set-up call when the verify token matches. `POST` checks `X-Hub-Signature-256` over the raw body, ignores any other number's notices, stores each once in `whatsapp_event` by Meta's id, and answers 200; the jobs `whatsapp.event` (delivery, partners) and `whatsapp.chat` (guests) do the work, and a failure is tried five times. A stored notice has no number in it, and its words (contact details taken out first) are cleared once used.

Someone who hides their number arrives with Meta's id for them (`from_user_id`) and no `from`; chats answer to that id. A partner is known only by number.

## Partners' Yes and No (#507, D301)

The ask (`partner_ask`) has **Yes**, **No** and a link. A tap counts only from the partner's business number (`partner_profile.whatsapp_contact`), and only for that partner's own stop. It goes through `answerAsPartner()`, the same function as their Home: after payment, before the deadline, under the booking's lock, audited `through: "whatsapp"`. **No** asks for one of the reasons in a list, then says what it does (the whole booking is cancelled and refunded in full) and needs a second tap. Typed words never answer an ask: they get the page's link and go to a person. When a tap arrives without its button (WhatsApp Web can lose it), the reply is the page's link. While WhatsApp is on, a host changes a partner's number only with two-step sign-in, since that number can refund a guest. The setting **A partner's Yes or No in WhatsApp** turns the buttons into a link.

## Chats (#61, D302)

- A guest's words go to `answerGuest()`: a person if one has the chat, if they ask for one, or if the concierge is off; else `conciergeWhatsAppTurn()` ([53](53-concierge.md)), under the same monthly cap and limits, with each reply counted at Meta's rate from System → Concierge. Before the first answer in a chat a fixed line says an AI answers, whose and in which country, and how to get a person (D239). Every line carries its notice's id, so a job run again after a crash says nothing twice.
- A person gets it after two misses in a row (a setting), at a limit, or on an error. It shows on the host's Today and Inbox, and their owners and admins get one email with the link and no words of the guest's; another when the guest writes again and still waits, once an hour at most by default.
- **Inbox** (`layers/inbox`): the host's owners and admins, and sys-admins, read the chat and reply for 24 hours after the guest's last message (Meta's rule for words outside a template), never after a STOP. The list shows no words or numbers; opening a chat and replying are audited, without the words.
- `whatsapp_chat` holds the number, up to 60 messages (contact details taken out) and who has it. It is deleted 30 days after the last message, and with the concierge's record of it when the guest asks to be forgotten, and is in the copy of what we hold.

## Tables

`message_log`, `whatsapp_chat`, `whatsapp_event`, `whatsapp_stop` (`server/database/schema/messaging.ts`, migrations 0095 and 0114): RLS on with no policies, so only the server reads them.

## Checks

`tests/unit/platform/whatsapp.test.ts`, `tests/unit/platform/notify.test.ts`, `tests/unit/messaging/messages.test.ts`; the smoke step "WhatsApp, end to end with a stand-in Meta": `scripts/whatsapp-check.mjs` starts its own server with WhatsApp on, with stand-ins for Meta (port 4014), Paystack, Arkesel and the model. The rest of the smoke test runs with it off, which is the proof that nothing changes until it is on.

## Openings, codes, weather and alerts (#715, D339)

- **An occasion opens:** `tellOpenings()` (`layers/messaging/server/utils/openings.ts`, queue `occasions.opened`, every minute, with WhatsApp on or off). It keeps `theme.opened_at`, and tells who asked before it through `notifyGuest()`. An occasion with something off sale isn't open. A text goes only to someone whose ticked words name texts (`agreedToTexts()`); one that covers a message not delivered waits for the sweep, which checks everything again. Its hard blocks are in [35](35-one-way-doors.md).
- **A shared plan's code:** `sendJoinCode()` (`layers/groups/server/utils/groupData.ts`) calls `sendWhatsApp()` itself: a code never goes in `message_log`. `codeCover.ts` holds it in memory while it works, to text it if Meta says it wasn't delivered. Meta writes an authentication template's words; ours is only the code.
- **Weather moves and changes:** `notifyPartnerMoves()` and `notifyChangeAsks()` send with `sendToPhone()`; `answerWeatherTap()` answers the tap with `answerMove()` or `answerChange()`. A move's button carries when it was asked. The host's **A partner's Yes or No** setting applies here too.
- **Alerts:** `alertTeam()` (`server/utils/teamAlert.ts`) sends to `NUXT_ATTENTION_PHONES`, keyed like the alert's email, so a refused email tried again repeats nothing (when another item has joined it since, the message for both is new).
- **`sendToPhone()`** (`messageLog.ts`) is one message to a phone: WhatsApp, else one text, both claimed in `message_log`. A message about no booking has no `booking_id` or `audience` there.

## Not yet

The blind model test on the WhatsApp instructions: #716.

## Meta's rules this relies on

- [Webhook signatures and payloads](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview), [business-scoped user ids](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-scoped-user-ids), [error codes](https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes), [pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing) (read 24 Dec 2026).
