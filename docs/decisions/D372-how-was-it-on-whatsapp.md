## 2026-12-26 — D372: How was it? on WhatsApp has a button to the stars, and nobody is asked after a funeral

- **Decision (#773, #885):**
  - **A button.** `review_request` asks for stars on the booking page or a reply, with **Rate my trip**, which opens that page. A reply still goes to a person in the Inbox. The template keeps its name, since nothing has gone to Meta (#886); once it has, new words need a new name.
  - **Never after a quiet occasion** (`QUIET_OCCASIONS`: the funeral weekend). No message goes, and the booking page has no How was it? card and takes no rating. It follows the list that already keeps those pages still and without upsells, which is code, not a setting.
  - **Only when there is a stop to rate.** A stop taken from an occasion that wasn't a product on sale when they booked has nothing to rate. A booking with only such stops has no card, so the message, whose words now promise one, doesn't go. Before, it did, asking only for a reply. This wasn't in #773: Josh says yes or no in the pull request.
- **Why:** a family was thanked for travelling and asked how it was the day after a burial. For everyone else the stars were found only by opening the booking page.
- **Replaces:** D334's "The WhatsApp message doesn't link to the page yet". The rest of D334 and D300 stands.
