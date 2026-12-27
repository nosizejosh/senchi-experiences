## 2026-12-26 — D410: People around writes to a guest when someone asks, and when they get a yes

- **Decision (#982):** two messages, through `notifyGuest()` and the outbox (D88, D148): to whoever opened a table when someone asks for a seat, and to whoever asked when they get a yes. WhatsApp or a text, and email, to the booking's own contact.
  - **They name nobody, no place and no time:** a phone's screen is read by whoever is beside it. The link opens the page.
  - **Once for each ask,** however often it is taken back and asked again. With an ask waiting already, the next brings no message.
  - **Looked at again as it is sent:** nothing goes if either has turned it off, cancelled, been hidden or blocked the other since.
  - **The page says so before it is turned on** ("I'll message you on the number or email you booked with…"), and so does the privacy notice.
  - **A switch in System → Planner,** on by default. While People around is off nothing goes.
- **One new WhatsApp template,** `around_news`, for both. Meta has to approve it; until then a text goes.
- **Replaces:** in D387, "any message about an ask" among what isn't there.
