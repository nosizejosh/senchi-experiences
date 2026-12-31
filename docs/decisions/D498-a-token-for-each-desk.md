## 2026-12-31 — D498: Each desk has its own token, for the tools it names, and it runs out

- **Decision (#1092; a one-way door, D88):**
  - **One token a desk,** for one of the five staff desks (Sales, Supply, Trip days, Growth, Finance). It opens only the tools ticked when it was made. What a token may do is never changed: revoke it and make another.
  - **Made by a sys-admin with two-step sign-in,** shown once. We keep its sha256 and its last four characters. It is 32 random bytes, so the hash needs no salt.
  - **It runs out** after the days given, 90 at most by default. **Revoke** stops it on its next call, and any sys-admin can, without two-step sign-in: shutting a door never waits.
  - **It stands on whoever made it.** When they are no longer a sys-admin it opens nothing.
  - **A cookie never counts.** A browser signed in as a sys-admin is refused without a token, and no website may call the API.
  - **Every call of a tool is one line in the event log, and so is every refusal,** with the desk, the token's id, the tool and why, and never an argument or an answer. If the line can't be written there is no answer. Calls past the minute's number are one line a minute. A wrong token has no desk to name, so it is only in the server's own log of requests.
  - **Off as it starts.** The switch refuses every token at once. Settings in System → Ops access: the longest a token may last (90 days), calls a minute for one token (30), things one may leave in a day (50; a call that leaves nothing isn't counted), leads, entries or drafts in an answer (100), days a used or dropped draft is kept (30).
- **This widens D455 and D439,** which said the atlas and the pipeline are for sys-admins alone. A desk holding a token for it now reads the names, kinds, areas and stages of the atlas, and the names, stages and values of the pipeline. Contacts, rates, pins and notes stay as they were. Whoever runs that desk's AI sees what it reads.
- **Why:** a key for everything, that lasts for ever and that nobody can name the holder of, is how a small leak becomes a large one.
- **Builds on:** D27, D61, D88, D402, D435. **Changes:** D439 and D455, as above.
