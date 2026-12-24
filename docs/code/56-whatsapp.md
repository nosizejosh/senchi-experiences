# 56 WhatsApp: templates, partners' Yes and No, and chats (#43, #507, #61, D280 to D283)

Messages by Meta's WhatsApp Cloud API, called directly. It ships **off**: until `NUXT_WHATSAPP_ENABLED=true` and every `NUXT_WHATSAPP_*` setting below is there, no code path here sends, the webhook answers 404, no job runs but the 30-day clear-out, and messages go by SMS and email exactly as before. Switching it on: [the manual](../manual/34-whatsapp.md).

## Settings

| Setting | What |
| --- | --- |
| `NUXT_WHATSAPP_ENABLED` | `true` switches it on, with all of the next five |
| `NUXT_WHATSAPP_ACCESS_TOKEN` | A system user's permanent token |
| `NUXT_WHATSAPP_PHONE_NUMBER_ID` | Meta's id for the number, not the number |
| `NUXT_WHATSAPP_APP_SECRET` | Checks that a notice came from Meta |
| `NUXT_WHATSAPP_VERIFY_TOKEN` | Our own words, 16 or more, for Meta's set-up call |
| `NUXT_WHATSAPP_BUSINESS_ACCOUNT_ID` | Only to submit templates and read their state |
| `NUXT_WHATSAPP_API_VERSION` | `v25.0` by default |
| `NUXT_WHATSAPP_API_BASE` | Tests only: a stand-in on localhost, ignored when messages are live or in production |
| `NUXT_CONCIERGE_WHATSAPP_ENABLED` | The concierge answers guests who write in (D283); its own switch, off by default |

## Sending (D280)

- **`sendWhatsApp()`** (`server/utils/whatsapp.ts`) is the only code that calls Meta. The outbox comes first (D88): unless messages are live, only the allowlist's numbers are sent to. It answers `sent`, `held`, `no_address`, `not_configured`, `failed` (with Meta's code, and whether to try again) or `unclear` (no answer or a 5xx: it may have gone, so it is never sent again blindly).
- **`sendTemplate()`** (`server/utils/messageLog.ts`) claims a `message_log` row (unique kind, subject and channel) before it sends, so a message goes once however often its job runs. The row holds the outcome, Meta's id and a keyed hash of the number, never the number.
- **One text covers it.** Refused at once: `notifyGuest()` goes on to SMS. Refused later by a `failed` status, or unclear with no word for 10 minutes: `coverBySms()` sends the text kept in `cover_text`, once, to the same number if the booking still has it. The kept words are cleared when it is delivered, covered, or a day old.
- **`notifyGuest()`** (`server/utils/notify.ts`, D148) keeps its order: WhatsApp, SMS if that didn't reach, email as the copy. Receipts, split reminders and weather messages keep their own ledgers for SMS and email; WhatsApp's is always `message_log`.
- **STOP** keeps a keyed hash in `whatsapp_stop`; from then on WhatsApp is skipped for that number and texts and emails carry on. **START** removes it.

## Templates

Written once in `layers/messaging/shared/utils/templates.ts`, all in English and of Meta's `UTILITY` kind. System → Reminders shows each with Meta's word on it; **Send to Meta for approval** (two-step sign-in, a confirm) submits those Meta doesn't have. To change the words of one already approved, give it a new name: Meta approves words. A unit test keeps this list in step.

| Name | To | Words | When |
| --- | --- | --- | --- |
| `payment_receipt` | guest | Payment received: {{1}} for booking {{2}}, reference {{3}}. {{4}} Sold by {{5}}. Thank you. | A payment is verified with Paystack |
| `refund_receipt` | guest | Refund on its way: {{1}} for booking {{2}}, to the account that paid {{3}}. It can take a few working days to arrive. | A refund is processed |
| `split_reminder` | guest | Your share for the group's trip on {{1}} is {{2}}, to pay by {{3}}. {{4}} Pay it on the group's page, by mobile money or card. | A share of a split booking is waiting, or an organiser taps Remind |
| `weather_update` | guest | News about the weather and your booking {{1}}: {{2}} The details, and what you can do, are on your booking page. | The forecast crosses a stop's line, a partner answers a move, or a weather change takes a step |
| `booking_received` | guest | We have your booking {{1}}: {{2}} on {{3}}, for {{4}}. {{5}} We'll write again as soon as it is settled. | A quote is asked for, or a paid booking waits for a partner's yes |
| `booking_confirmed` | guest | You're booked: {{1}} on {{2}}, for {{3}}. {{4}} Your booking is {{5}}, and its page has the plan and directions. | A booking is confirmed |
| `quote_ready` | guest | Your quote for {{1}} on {{2}}, for {{3}}, is {{4}}. {{5}} Every stop and its price is on your booking page. | Staff send a quote |
| `booking_details` | guest | Here is your booking {{1}}: {{2}} on {{3}}, for {{4}}. {{5}} The rest is on your booking page. | Staff send a booking again |
| `balance_due` | guest | The rest of your booking {{1}}, {{2}}, is due {{3}}. Pay it on your booking page, by mobile money or card, to keep your day. | Before a balance is due, and on the day |
| `trip_reminder` | guest | Your trip is coming up: {{1}} on {{2}}. {{3}} Your booking is {{4}}, and its page has the plan, directions and the weather. | A week and two days before a trip |
| `trip_today` | guest | Today is the day: {{1}}. {{2}} Your booking is {{3}}: follow the day on its page. | The morning of the trip, with the driver's number when there is a pick-up |
| `review_request` | guest | Thank you for travelling with us on {{1}}. How was it? Reply here with a few words, good or bad: a person reads every one. | The day after a trip |
| `partner_ask` | partner | A guest has paid for {{1}}, {{2}}, {{3}}. {{4}} Please answer by {{5}}, Ghana time: no answer by then counts as no, and the guest is refunded. This is booking {{6}}; tap Yes or No. | A guest has paid for a stop the partner must confirm |
| `partner_booking` | partner | New booking, already confirmed: {{1}}, {{2}}, {{3}}. {{4}} This is booking {{5}}; there is nothing to answer. | A guest has paid for a stop that is confirmed at once |
| `partner_reconfirm` | partner | Coming up: {{1}}, {{2}}, {{3}}. {{4}} This is booking {{5}}. If anything is in the way, tell us now on {{6}}, so we can look after the guest. | A day before the stop starts |
| `partner_cancelled` | partner | Cancelled: {{1}}, {{2}}, booking {{3}}. The guests won't be coming, so please let their places go. | A booking the partner was told about is cancelled |

## Messages that came with WhatsApp (D281)

`runNotices()` (`layers/messaging/server/utils/notices.ts`) runs each minute, only while WhatsApp is on. Received, confirmed and cancelled are read from the booking's audit rows of the last two hours, so the money code sends nothing itself and switching on never writes about old bookings. The rest go by date, inside the push reminders' hours: two trip reminders, the balance (not split bookings, D218, nor a company's credit, D254), the morning of the trip with the driver's number, How was it? (WhatsApp only), and a partner's reminder a day before. Each part runs on its own, so trouble in one doesn't stop the others. All but How was it? fall back to SMS and email. The days and hours are settings: System → Reminders → **WhatsApp messages** (`messageRules.ts`, D267).

## The webhook

`GET /api/whatsapp/webhook` answers Meta's set-up call when the verify token matches. `POST` checks `X-Hub-Signature-256` over the raw body, ignores any other number's notices, stores each once in `whatsapp_event` by Meta's id, and answers 200; the jobs `whatsapp.event` (delivery, partners) and `whatsapp.chat` (guests) do the work, and a failure is tried five times. A stored notice has no number in it, and its words (contact details taken out first) are cleared once used.

Someone who hides their number arrives with Meta's id for them (`from_user_id`) and no `from`; chats answer to that id. A partner is known only by number.

## Partners' Yes and No (#507, D282)

The ask (`partner_ask`) has **Yes**, **No** and a link. A tap counts only from the partner's business number (`partner_profile.whatsapp_contact`), and only for that partner's own stop. It goes through `answerAsPartner()`, the same function as their Home: after payment, before the deadline, under the booking's lock, audited `through: "whatsapp"`. **No** asks for one of the reasons in a list, then says what it does (the whole booking is cancelled and refunded in full) and needs a second tap. Typed words never answer an ask: they get the page's link and go to a person. When a tap arrives without its button (WhatsApp Web can lose it), the reply is the page's link. The setting **A partner's Yes or No in WhatsApp** turns the buttons into a link.

## Chats (#61, D283)

- A guest's words go to `answerGuest()`: a person if one has the chat, if they ask for one, or if the concierge is off; else `conciergeWhatsAppTurn()` ([53](53-concierge.md)), under the same monthly cap and limits.
- A person gets it after two misses in a row (a setting), at a limit, or on an error. It shows on the host's Today and Inbox, and their owners and admins get one email with the link and no words of the guest's.
- **Inbox** (`layers/inbox`): the host's owners and admins, and sys-admins, read the chat and reply for 24 hours after the guest's last message (Meta's rule for words outside a template). Opening a chat and replying are audited, without the words.
- `whatsapp_chat` holds the number, up to 60 messages (contact details taken out) and who has it. It is deleted 30 days after the last message, with the guest's other data when they ask to be forgotten, and is in the copy of what we hold.

## Tables

`message_log`, `whatsapp_chat`, `whatsapp_event`, `whatsapp_stop` (`server/database/schema/messaging.ts`, migration 0083): RLS on with no policies, so only the server reads them.

## Checks

`tests/unit/platform/whatsapp.test.ts`, `tests/unit/platform/notify.test.ts`, `tests/unit/messaging/messages.test.ts`; the smoke step "WhatsApp, end to end with a stand-in Meta": `scripts/whatsapp-check.mjs` starts its own server with WhatsApp on, with stand-ins for Meta (port 4014), Paystack, Arkesel and the model. The rest of the smoke test runs with it off, which is the proof that nothing changes until it is on.

## Not yet

An occasion opening, access codes, moves for weather and changes to a partner's stop, and Josh's own alerts go by SMS and email as before (#715). The blind model test on the WhatsApp instructions: #716.

## Meta's rules this relies on

- [Webhook signatures and payloads](https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/overview), [business-scoped user ids](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-scoped-user-ids), [error codes](https://developers.facebook.com/documentation/business-messaging/whatsapp/support/error-codes), [pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing) (read 24 Dec 2026).
