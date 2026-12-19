## 2026-12-19 — D237: The concierge's model talks and the engine decides; the model is chosen by a blind test, Claude Haiku 5.5 if it's a tie
- **Status: proposed (#61).** Josh chooses on the pull request; the file is rewritten to the choice before it merges.
- **Decision (proposed):**
  - **The model only talks.** The concierge is a language model with tools that call the server functions the planner already uses: the catalogue, `quoteDay()` (D39), availability and holds. Every price, date, place left and deposit it says comes from a tool's answer in the same turn. It can't take money: it gives the guest a booking link they pay themselves, as agents do (D34). One concierge serves the web first and WhatsApp later (D238).
  - **The model: a blind test, then the cheapest that passes.** Before building, 30 scripted Senchi conversations (each occasion, a group, a budget, a full day, a no, a Twi–English message after translation) run on Claude Haiku 5.5, OpenAI gpt-6-luna and Gemini 3.5 Flash-Lite, scored without the model's name. It must invent no price, date or availability in 30 of 30; then tool use, the buddy voice (D36, "I", never "we") and length. The cheapest that passes wins. On a tie, Claude Haiku 5.5, because the API deletes prompts within 30 days, never trains on them and needs no logging switch turned off (D239). This file was drafted by a Claude model, which is one more reason the test is blind.
  - **Other languages.** The model works in English. A guest's Twi, Fante, Ga or Ewe goes through Khaya's translation in and out (D236). Whether a model can answer in Twi directly is tested by native speakers in the same round; until one passes, translation is the route.
  - **Limits.** At most 20 guest turns a conversation and 5 conversations a phone or browser a day; the monthly spend cap in D239. When the cap or the switch is off, guests get the planner without the chat. The planner never needs the concierge to book (D40).
- **Options (prices per million tokens, checked 19 Dec 2026; cost per conversation from D239's assumptions):**

  | Model | Input / output | Per conversation | 1,000 conversations a month | Data |
  |---|---|---|---|---|
  | Claude Haiku 5.5 (Anthropic) | US$0.10 / 0.50 (prompts up to 100,000 tokens); cached input US$0.01 | US$0.0056 | GH₵72 | Deleted within 30 days; not used to train |
  | OpenAI gpt-6-luna | US$0.10 / 0.50; cached US$0.01 | US$0.0055 | GH₵70 | Kept up to 30 days for abuse checks |
  | Gemini 3.5 Flash-Lite (Google) | US$0.30 / 2.50; no caching price found | US$0.038 | GH₵484 | Paid use isn't used to improve Google's products; abuse logs kept 55 days; request logging is on by default for new projects and must be turned off |
  | Gemini 3.6 Flash (Google) | US$1.50 / 7.50 from 1 January 2027 (half that until 31 December 2026) | US$0.082 | GH₵1,048 | As above |
  | Claude Sonnet 5.5 (for comparison, if Haiku fails the facts test) | US$2 / 10 | US$0.106 | GH₵1,352 | As Haiku |

  All three companies serve Ghana from their API. Any of them is cheap at our volume; the choice turns on never inventing a fact, and on what happens to guests' words.
- **Why:** #61 and the PRD's Phase 1 concierge, web then WhatsApp. The quote engine and holds already guard every amount (D35, D39), so the safe design is a model that can only ask them. At 1,000 conversations the small models cost under GH₵100 a month, so price isn't the deciding factor.
- **Replaces:** #111's stretch note ("an AI call turns free text into the structured plan"): that comes with the concierge, through the same tools.
