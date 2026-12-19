## 2026-12-19 — D239: What the concierge sends to outside providers, how long it's kept, and a monthly spend cap paid from 82Brands profit
- **Decision (#61; Josh, 19 Dec 2026: as proposed, without Ghanaian languages):**
  - **What each provider gets: only what its step needs.**

    | Provider | Gets | Never gets |
    |---|---|---|
    | Chat model (D237) | The guest's words, the plan so far (occasion, date, group size, stops), published catalogue facts and the engine's answers | Names, phone numbers, emails, booking codes, payment details, gift card codes, partners' net rates, anything from another guest |
    | Meta (D238) | The guest's WhatsApp number and the messages, which WhatsApp can't work without | The booking record beyond what the concierge writes in the chat |

    A server-side filter strips anything shaped like a phone number, email or booking code from what goes to the model, and a unit test proves it, as the log rule does today (CLAUDE.md, "No guest contact details in logs"). No speech or translation provider is used while Ghanaian languages are shelved (D236).
  - **How long it's kept.**
    - Our side: concierge chats are kept 30 days for fixing mistakes, without contact details, then deleted; a chat that became a booking keeps only the plan, as now. Spend counters keep numbers only.
    - Providers' side, as each states it (19 Dec 2026): Anthropic's API deletes inputs and outputs within 30 days and doesn't train on them. OpenAI keeps API data up to 30 days for abuse checks. Google's paid Gemini API doesn't use it to improve products but keeps abuse logs 55 days, and request logging is on by default for projects made since 26 October 2026, so it would have to be switched off.
  - **Telling guests.** The first time a guest opens the concierge, one line says that an AI helps plan and is told what they type. The privacy page lists each provider and the country it processes in.
  - **Registration and the law.** The Data Protection Commission registration (an open licence item for the site) lists these providers and the transfers abroad. Sources disagree on whether Act 843 limits sending personal data abroad, so the lawyer is asked before launch whether the line above is enough or written consent is needed.
  - **Who pays, and a cap.** Every cost here is the site's, paid from 82Brands profit and never from Senchi building money or savings (senchi-finance-limits.md). **System → Concierge** gets a monthly cap: GH₵500 to start, which Finance may change. The site counts its own spend as it goes (model tokens and WhatsApp messages, at rates kept as settings). At 80% it alerts the attention emails (D83); at 100% the concierge hands guests to the planner until the 1st.
- **Monthly cost estimate** (estimates from public price pages on 19 Dec 2026, not quotes; GH₵12.80 to the US dollar, the card rate used in D132's costs; Bank of Ghana's interbank rate on 18 Dec was GH₵11.93):

  | Conversations a month | 50 | 200 | 1,000 |
  |---|---|---|---|
  | Chat model, Claude Haiku 5.5 | GH₵4 | GH₵14 | GH₵72 |
  | WhatsApp, if every conversation were on WhatsApp | GH₵0 | GH₵51 | GH₵461 |
  | **Ceiling** (all on WhatsApp) | **GH₵4** | **GH₵65** | **GH₵533** |
  | **Likely mix** (half on WhatsApp) | **GH₵4** | **GH₵14** | **GH₵277** |
  | Web only | GH₵4 | GH₵14 | GH₵72 |

  - **Assumptions:** a conversation is about 8 guest turns and 12 model calls, each with 6,000 tokens of instructions and catalogue cached, 2,000 fresh tokens in and 300 out. A WhatsApp conversation is 10 replies; each business number gets 1,000 free service messages a month, then US$0.004 each (D238). The half-on-WhatsApp share is a guess, to be replaced by real figures after a month.
  - **What moves the total:** WhatsApp replies past the free 1,000. Swapping Haiku for Sonnet 5.5 would add about GH₵1,280 a month at 1,000 conversations, which would breach the cap.
- **Why:** chat messages are personal data under Act 843, and they leave Ghana for the model provider. Sending only what each step needs and telling guests plainly keeps that small and honest. A cap with a fallback means a busy month can't run the costs past what 82Brands' profit can carry, and booking never stops when it trips.
- **Replaces:** Nothing. D134's 24-month removal of guests' contact details still applies to bookings; concierge chats are kept for less.
