## 2026-12-20 — D274: The concierge's limits are settings in System → Concierge, beside its cap

- **Decision (#665, D267, D251):** on D268's pattern, `rules.concierge_limits` in **System → Concierge**, beside the monthly cap they protect, each defaulting to the value it was built with:

  | Setting | Default | Bounds |
  | --- | --- | --- |
  | Messages in one conversation | 20 | 5 to 50 |
  | New conversations a phone may start a day | 5 | 1 to 20 |
  | New conversations from one address a day | 30 | 5 to 200 |
  | Model calls for one guest message (tool rounds included) | 6 | 2 to 10 |
  | Characters in one guest message | 500 | 100 to 2,000 |
  | Characters kept of one reply | 1,200 | 300 to 4,000 |
  | Tokens the model may write a call | 500 | 100 to 2,000 |
  | Seconds before the planner answers instead | 20 | 5 to 60 |
  | Days one availability look may cover | 14 | 1 to 14 (the public API's own limit) |

  - **Bounds** are cost and abuse bounds: the tops keep one answer to a few cents at the default model's rates, and the monthly cap still stops the spend whatever they are.
  - **Applied from the next message.** A conversation is a few minutes of chat, not something agreed, so nothing is snapshotted: one already open follows the new numbers (a lower message limit ends it at once).
  - **The model is told the days:** `conciergeTools(days)` gives the availability tool its maximum and wording, and the tool runner never asks for more days than set, whatever the model sends.
  - **Fixed:** messages a minute from one address (10, abuse; docs/code/55 section 3). **Not here:** how long a conversation is kept (30 days) goes with the privacy notice in #664.
  - **`CONCIERGE_LIMITS`** stays in `concierge.ts` as the values as built: the defaults, and what the blind model test (`scripts/concierge-model-test.mjs`) runs on, since that file imports nothing.
- **The privacy notice** says a phone may start five conversations a day "unless 82Brands sets another number up to 20" (privacy-2026-12-20-dad7ca4a).
- **Owner:** the platform.
- **Why:** Josh, 19 Dec: "any business rule should be configurable with sensible defaults" (D267). D251 set these as constants beside the cap; the cap was already a setting.
- **Replaces:** the fixed limits of D237 and D251 (other than messages a minute and the days kept), which are now the defaults.
