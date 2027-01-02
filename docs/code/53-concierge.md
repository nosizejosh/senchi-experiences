# 53 The AI concierge: the talk bar, the tools, the model, the cap (#61, D237 to D239, D248 to D252)

The concierge answers in the planner's talk bar when the planner can't do what the guest typed (D248). It only talks: every price, date and place comes from a tool that asks the catalogue, availability or the quote engine in the same turn (D237, D249). It never holds, books or takes money; the guest books in the planner. Off unless its switch and key are set (D250). English only (D236). WhatsApp comes later, through the same turn loop (D238, #43).

## Files

| File | What it does |
| --- | --- |
| `layers/concierge/shared/utils/concierge.ts` | Imports nothing, so the model test runs it as it is. `CONCIERGE_PROVIDERS` (name, country, default model), `CONCIERGE_LIMITS` (the limits as built: System → Concierge's defaults, `conciergeRules.ts` `CONCIERGE_LIMIT_RULES`, #665, D277, which `conciergeTurn()` reads; `messagesPerMinute` fixed; how long conversations are kept is System → Guests and data's, D282), `conciergeTools(days)` (the tools with the availability look's days), `CONCIERGE_FIXED` (the English-only and limit lines), `scrubContact()` (phone numbers of 9+ digits, emails, `SNCH-` and `SNX-` codes), `cedisText()`, `CONCIERGE_TOOLS`, `planContextLine()`, the settings (`CONCIERGE_DEFAULTS`, bounds, diff), `costMicroUsd()`, `microUsdToPesewas()`, `capState()` |
| `layers/concierge/server/utils/conciergeModels.ts` | Imports nothing. `modelCall()` for Anthropic (Messages API, instructions and tools marked for its cache), OpenAI (Chat Completions) and Gemini (generateContent, a smaller schema), over `fetch`; `ModelError` (status and a short reason, never the request); an empty tool list is left out of the request (Ask Help sends none, #666); `runTurn()`: the model answers or calls tools, each run by `exec`, up to the set calls (6 by default) |
| `layers/concierge/server/prompts/guests-planner.v2.ts`, `guests-whatsapp.v2.ts`, with `guests-care.v2.ts` and `guests-facts.v1.ts` | What the model is told, as versioned files (#1093, D435): never edited, a change is the next version ([72](72-ai-gateway.md)) |
| `layers/concierge/server/lib/guestNames.ts`, `guestWords.ts` | `scrubNames()` and `scrubGuest()`: a guest's words without names (#1201, D523). The server's alone, since the list of names would add to the planner's download |
| `layers/concierge/server/utils/conciergeTools.ts` | `runConciergeTool()`: each tool through `v1Read.ts` and `planDay()`; answers as short JSON with GH₵ written out (`quoteForModel()`); `change_plan` and `plan_link` record the effect for the planner; a refusal becomes `{ refused }` for the model to pass on |
| `layers/concierge/server/utils/conciergeEnv.ts` | `conciergeEnv()`: the switch, key, provider, model, stand-in base (unit-tested) |
| `layers/concierge/server/utils/conciergeSettings.ts` | `getConciergeSettings()` (the cap and the model's prices, which every AI desk is counted at), kept 15 seconds in `settingStore()` as every setting is (#1135), `monthSpend()` |
| `layers/concierge/server/utils/conciergeService.ts` | `saveConciergeSettings()` and the history, `conciergeOn()` (switch, key, cap; kept 30 seconds the same way, and looked at again after a save or at the cap), `conciergeTurn()` (below), the 80% and 100% emails, `deleteOldConversations()` |
| `layers/concierge/server/api/concierge/status.get.ts` | `GET /api/concierge/status`: `{ on, keepDays, provider: { name, country, keeps } }`, nothing else |
| `layers/concierge/server/api/concierge/chat.post.ts` | `POST /api/concierge/chat`: one message (below) |
| `layers/concierge/server/api/admin/concierge/` | `GET` (sys-admins: status, settings, history, the month, the conversations kept, without words), `PUT` (two-step sign-in, a reason, the version read), `GET :id` (one conversation, audited) |
| `layers/concierge/server/plugins/conciergeRetention.ts` | The daily clear-out at 04:41 Accra time: conversations, and Ask Help's questions (#666, D269), each on its own |
| `layers/concierge/app/composables/useConcierge.ts` | The planner's side: the status when the talk box is used (`wake()`), the browser's id, the conversation for this occasion in this tab, the first-use line, `ask()` |
| `layers/concierge/app/pages/admin/[tenant_slug]/system/concierge.vue` | System → Concierge |
| `layers/catalogue/app/pages/plan/[theme]/index.vue` | The talk bar: `applyChange()` and the chat start send what they can't do to `askConcierge()`; the reply area shows "You asked", the reply, Undo and the concierge's buttons; **New** on a stop it added |
| `server/database/schema/concierge.ts`, `supabase/migrations/0075_concierge.sql` | `concierge_conversation` and `concierge_spend`: platform tables, RLS on with no policy |

## One message (`conciergeTurn`)

1. Off (no switch or key): `{ ended: 'off' }`. 10 a minute from one address, else 429. Over the month's cap: `{ ended: 'limit', reply }` (the fixed line).
2. The occasion must be bookable. An existing conversation needs its token (only its hash is stored; wrong is 404), and the message is counted in the same `UPDATE … WHERE turns < <the set messages>` (20 by default) that checks the limit (the database's own check stops at 50, the setting's top, D321); a new one needs the address under the set number (30 by default) today and, under an advisory lock on the browser's hash, this browser under the set number today (5 by default), and returns its token once.
3. The words go through `scrubGuest()`: contact details and codes, then names (below). The plan on screen (slugs, date, group, nights) is priced by `planDay()` for the plan line; the browser never sends an amount.
4. History: earlier guest words and replies only (the last 12), the guest's through `scrubGuest()` again and the replies through `scrubNames()`, for a conversation begun before #1201; tool answers are asked for again. The new message is the plan line plus the words.
5. `askDesk()` for the `guests` desk, the one door every model call takes ([72](72-ai-gateway.md)), with the tools, the set seconds and calls (20 and 6 by default, System → Concierge, #665). A provider error, a timeout or no answer: `{ ended: 'error' }`, counted as a fallback (with the tokens of the calls already made, from `TurnError`), and the planner replies as always.
6. The conversation and the month are updated in one go each (words, tokens, cost at the settings' rates, the outcome); the 80% and 100% emails are claimed by stamping the month first, so each goes once.
7. The answer: `reply`, and `plan` (with the engine's names), `link`, `person`, `removed`, `conversation`, `turnsLeft` as they apply.

## Names (#1201, D523)

`scrubNames()` puts `[name removed]` for a name it can tell is one, two ways: names on its list, wherever they stand (`CLEAR` in any case, `CAPITAL` with a capital), and words that stand where a name does ("my name is …", "my wife …", "Mr …", "Xanthe and I", "Regards, …"). `NOT_A_NAME` and `PLACE_NOUN` keep places, days, food and what we sell. `PLACES` are those called after a person, in any letters. It misses a name that is neither ("write Xanthe on the cake"), so the notice still asks guests not to type any. **The model is told what the mark is** in both of the guests' prompts (v3): go on without the name, never write the mark or ask. **A name got through, or a place was taken out:** add the sentence to `names.test.ts` first, then the word to its list.

On WhatsApp the host's Inbox keeps the name, for whoever answers; the model and the concierge's own record don't have it.

## The planner

- `useConcierge()` asks the status only when the guest goes to the talk box (`wake()` on focus and on the mic) or sends before that, once a page. Asked as the page loaded, the first-use line became the largest paint late and cost the planner its speed bar (73 against 98 on the phone profile, D248), so nothing about the concierge is in the page until then.
- Only when `applyChange()` (or the chat start's "what should the day have") understood nothing, and the phone is online, does `askConcierge()` send. Its plan is applied with `shape()` (one Undo step), the date, group and nights with their own setters, and the quote engine prices it again as always.
- The first-use line shows in the sky and the chat start alike and names the provider from the status. `ask()` holds a message (`{ held: true }`, nothing sent) until the line has been on screen (`shown()`, called by the planner after it renders): the mic or a very quick send gets "Before I answer, read the line above…" and the words back in the box. **Got it** or the first message sent stores `senchi:concierge-notice`. The browser keeps `senchi:concierge-device` (random) and, in the tab, `senchi:concierge:<occasion>` (the conversation's id and token).

## Checks

- `tests/unit/concierge/concierge.test.ts`: the scrubber, cedis, the instructions (I, English only, facts from tools, where Senchi is), the tools against the server's cases, the plan line, cost and the cap, the settings, the limits.
- `tests/unit/concierge/names.test.ts`: names taken out, and places, days and orders that stay.
- `tests/unit/concierge/models.test.ts`: each provider's request and answer against a stand-in `fetch`; refusals without the key; the turn loop.
- `scripts/concierge-check.mjs` (smoke, browser group): a stand-in Anthropic API on port 4013 and the server with the concierge on: the engine's total in the reply, the plan change, no name, phone, email or code reaching the model or the stored conversation, a wrong token, ask a person, a provider failure, the counters, 20 messages, 5 a day, 10 a minute, the cap and its email stamp, System → Concierge signed out, two-step sign-in to change, an audited read.
- The smoke test runs with the concierge on (no model listening except during its check), so axe, Lighthouse and the flow checks see the planner as guests will.
- `tests/ai/`: the desk's test set, planner and WhatsApp (#1094, D436, [72](72-ai-gateway.md)). A change to its instructions, tools or default model needs a passing real run on file.
- `scripts/concierge-model-test.mjs`: the blind model test (D252, `docs/concierge/model-test.md`), not part of CI.

## Ask Help (#666, D269)

Help's "Ask how to do something" uses this provider, key, model, stand-in and the gateway (its own desk, `help`), the token rates in these settings, and `scrubContact()`; its own switch (`NUXT_HELP_ASK_ENABLED`), cap and settings; its card sits under this page's. See `docs/code/36-in-app-manual.md` › Ask Help.

## On WhatsApp (D238, D302)

`conciergeWhatsAppTurn()` answers a guest's chat with the same tools, model, cap and limits (`answerAndRecord()`), its own instructions (`guests.whatsapp`: this site's trips only, short plain words, a link to plan and pay) and tools (`conciergeWhatsAppTools()`: no `change_plan`, since a chat has no plan on screen; `price_plan` names its occasion; `not_understood` counts a miss towards a person). It can't see bookings: a question about one goes to a person. Conversations are kept with `theme` `whatsapp`. Off unless `NUXT_CONCIERGE_WHATSAPP_ENABLED=true`. The chat, the handover and the Inbox: [58](58-whatsapp.md).

## What it couldn't find (D500)

When `search_experiences` answers with nothing, `answerAndRecord()` hands the search to `noteAsks()` in the field layer once the answer is written. It counts which thing on our list it was for, never its words, and only while atlas leads are on: [77](77-atlas.md#leads-1111-d499-d500).

## Not yet

- A real run of the desk's test set (D436), and the blind model test on the WhatsApp instructions (#716, D302), before `NUXT_CONCIERGE_WHATSAPP_ENABLED`.
- Ghanaian languages (D236).
- Turning it on: after the model test, the DPC registration and the lawyer's answer (D239, D250).
