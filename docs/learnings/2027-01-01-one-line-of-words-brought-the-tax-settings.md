## 2027-01-01 — One line of words brought the tax settings to every stay (#1445)

| What happened | Why | Fix | Check |
|---|---|---|---|
| Every stay, experience and partner's product page downloaded the tax settings' names again, four days after #1174 took them out | A hunt's words took `shortDay()` from the partner portal's file. That file imports the receipt, which imports the tax settings. The smoke step that sees it runs on releases alone (D522), so it reached develop unseen | `shortDay.ts`, a file of its own | `guest-weight.test.ts` follows the written imports of guest pages and what they draw, however far, and prints the road to the tax settings. A name Nuxt imports by itself isn't followed: a booking and the gift cards still have them that way (#1464). It runs in the unit suite, so the pull request that does it fails |
