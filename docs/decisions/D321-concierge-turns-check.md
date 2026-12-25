## 2026-12-24 — D321: The database allows a concierge conversation as long as the setting does, 50 messages

- **Decision (#714):** `concierge_conversation`'s check on `turns` goes up from 40 to 50, the top of **Messages in one conversation** (D277). Migration 0106 adds the new check (`concierge_conversation_turns_max_check`) before it drops the old one.
- **Why:** with the setting above 40, a guest's 41st message failed with a 500. Lowering the setting's top to 40 would have changed what D277 decided.
- **Destructive migration:** dropping a constraint needs the label `destructive-migration-approved` (D173). No row changes, and the code before this migration works against it: it only allows more.
- **Replaces:** nothing; the check now matches D277.
