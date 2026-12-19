## 2026-12-19 — D238: The concierge comes to WhatsApp through Meta's Cloud API directly, after the web, and only about our own trips
- **Status: proposed (#61).** Josh chooses on the pull request; the file is rewritten to the choice before it merges.
- **Decision (proposed, option A):**
  - **Web first, WhatsApp second.** The concierge (D237) opens on the web in Phase 1 (from March 2027). It comes to WhatsApp only once Meta has verified 82Brands and the number exists (#29) and the templates and message log are built (#43). The same concierge answers in both places.
  - **Meta's Cloud API directly,** as D15 chose for messages: no reseller in between, so no reseller's fee per message.
  - **Only about our own trips.** Since 15 January 2026 Meta's WhatsApp Business terms bar general-purpose AI assistants. Business assistants for a company's own bookings and support are still allowed. The concierge answers about occasions, stays, experiences, prices, bookings and Senchi; anything else gets one short line saying what it can help with.
  - **Voice notes.** A guest's WhatsApp voice note in Twi, Fante, Ga or Ewe goes through Khaya (D236). Before acting, the concierge writes back what it heard and asks the guest to confirm, the WhatsApp version of the chips.
  - **A person when asked.** "Talk to a person", or two misunderstandings in a row, stops the concierge in that chat and raises a Today item for the host (D129's alert path), with the chat for context. A person replies from there.
  - **It sends messages to real people,** so it goes through the outbox and the live switch (`NUXT_MESSAGES_LIVE` and the allowlist, D88) and is listed in `docs/code/35-one-way-doors.md` when built.
- **Cost (Meta's rates from 1 October 2026; Ghana is in Meta's "Rest of Africa" market):**
  - A reply inside the 24 hours after a guest writes is a service message: the first 1,000 a month for each business number are free, then US$0.004 each.
  - A utility template (a booking link sent later, a reminder) costs US$0.004 from the first one; a marketing message costs US$0.0225.
  - At about 10 replies a conversation: free up to about 100 conversations a month; GH₵51 at 200; GH₵461 at 1,000 (at GH₵12.80 to the dollar).
  - Meta may change rates on 1 January, 1 April, 1 July and 1 October; check its rate card again before #43 goes live. Meta's own pricing page was read only in a stored copy on 19 Dec; the 1 October figures are from several solution providers and the press.
- **Options:**

  | | How | Cost | Against it |
  |---|---|---|---|
  | **A. Our concierge on Meta's Cloud API** | Our model and tools (D237); Meta carries the messages | Service and utility rates above | We build the WhatsApp side (#43, planned anyway) |
  | B. Meta Business Agent (Meta's own AI on the business number) | Meta's AI answers; billed by tokens since August 2026, US$2 a million tokens; providers put it at 4 to 5 US cents a reply | About GH₵5,100 to 6,400 a month at 1,000 conversations of 10 replies (delivery included) | It can't call our quote engine or holds, so prices could be wrong; guests' words go to Meta's AI; a second concierge to keep in step with the web one |
  | C. A reseller (Twilio and others) | Their API in front of Meta's | Meta's rates plus their own per-message fee | D15 already chose Meta directly |

- **Why:** #61 names web then WhatsApp. WhatsApp is where Ghanaian guests already plan trips with their groups (D66), so the concierge belongs there, but only after #29 and #43 exist, and only as an assistant for our own trips so the number stays within Meta's terms.
- **Replaces:** Nothing. D148's dispatcher is unchanged: it still chooses the channel for the messages the site sends on its own.
