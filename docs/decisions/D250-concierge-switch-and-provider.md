## 2026-12-19 — D250: The concierge ships dark: on only with its switch and key; the provider and model are Railway variables
- **Decision (#61):**
  - **Off unless both are set:** `NUXT_CONCIERGE_ENABLED=true` and `NUXT_CONCIERGE_API_KEY`. Read when asked, so changing them in Railway needs a restart, not a build. Without them `GET /api/concierge/status` says off, `POST /api/concierge/chat` answers `{ ended: 'off' }`, and the planner is unchanged.
  - **`NUXT_CONCIERGE_PROVIDER`** is `anthropic` (the default), `openai` or `gemini`; **`NUXT_CONCIERGE_MODEL`** defaults to that provider's model in D237's test (`claude-haiku-5-5`, `gpt-6-luna`, `gemini-3.5-flash-lite`). The three adapters (`conciergeModels.ts`) are plain `fetch`, with no SDK, and log a provider's status and a short reason only, never a prompt, a message or the key. Anthropic's instructions and tools are marked for its prompt cache.
  - **The privacy line and notice name the provider in use** (from the status route), so they stay true when the variable changes.
  - **`NUXT_CONCIERGE_API_BASE`** is for tests: a stand-in model, honoured only on localhost and never when `NUXT_SITE_ENV=production`, as for the weather and Paystack stand-ins.
  - **Turning it on is Josh's step, after the model test has passed for that model** (D252), the DPC registration lists the provider and the lawyer has answered on consent (D239, the Site row in the Department Inbox). Until then it stays off on staging and production.
- **Why:** #61 is built ahead of Phase 1 (March 2027) and must cost nothing and change nothing for guests until Josh decides.
- **Replaces:** Nothing.
