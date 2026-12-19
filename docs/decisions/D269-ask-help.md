## 2026-12-19 — D269: Ask Help answers "how do I …" from the manual, for testers first, with its own cap and nothing filed by itself
- **Decision (#666 part 2, following D267):** Help gets **Ask how to do something**, off until switched on. It answers only from the manual (D91, D92), quotes the steps and links each section it used, and says "The manual doesn't cover that yet" instead of guessing.
  - **What reaches the model:** the question, with phone numbers, emails and booking codes taken out (`scrubContact()`, D239), and up to 5 manual sections (12,000 characters) that Help's search (#666 part 1) ranks best among those **this reader may read**: a page or a `<!-- for: … -->` section hidden from them is never sent (`askHelpSections()` over `readableBlocks()`). No name, email, id, organisation, booking or guest data. When search finds nothing, the model isn't asked.
  - **Not covered, never a guess:** the model is told to write `NOT_COVERED` when the sections don't answer; an answer that cites none of the sections it was given is treated the same and not shown (`readAskHelpAnswer()`). Feedback and search are offered under it.
  - **The provider:** the concierge's provider, key, model and adapters (D250, D252) and its token rates (D251). Its own switch, `NUXT_HELP_ASK_ENABLED=true`, so it can go on for staff before the concierge goes on for guests.
  - **Settings (D267), in System → Concierge → Ask Help, saved as the concierge's are (two-step sign-in, a reason, bounds, the version read, history, audit):**

    | Setting | Default | Bounds |
    | --- | --- | --- |
    | Monthly cap, from 82Brands profit | **GH₵100** (the issue's suggestion) | 0 (off) to 5,000 whole cedis |
    | Email the attention list at | 80% of the cap | 10 to 99% |
    | Questions a person may ask a day | 20 | 1 to 200 |
    | Offered to testers / hosts / partners | **testers on**, hosts off, partners off | on or off each; sys-admins always |

    At the cap it stops until the 1st and Help's search stays; the attention emails get one note at the alert percent and one at the cap.
  - **Who first:** active testers (in /lab's Help and the back office's) and sys-admins; a paused or ended tester still reads and searches their pages but isn't offered Ask Help. Hosts and partners when a sys-admin switches them on. **Guests not yet:** on /help only once the lawyer's answer on the AI provider (D239) covers it; System shows the choice switched off with why.
  - **Unanswered questions don't open a docs issue by themselves.** Questions and answers are kept 30 days like the concierge's conversations (D239), then deleted by the same daily job; System → Concierge → Ask Help lists them, unanswered first, and opening the list is audited. A sys-admin turns what's missing into manual text by pull request. Filing by itself would copy people's own words into GitHub, which keeps them past 30 days, and one odd question would become an issue.
- **Schema:** `help_question` and `help_spend`, platform tables with RLS on and no policy, as the concierge's (migration 0077).
- **Fixed, not settings (D193, D267):** what is sent (only sections this reader may read, the question scrubbed), not showing an uncited answer, asking only from this site's own pages (the Origin), the 30 days, and guests off until D239's answer: these keep data and the law safe. Also fixed, as the size and safety of one call rather than a business choice: 5 sections, 4,000 characters each and 12,000 in all, 300-character questions, 700 tokens written, 2,000 characters of answer kept, 20 seconds, and 6 questions a minute per person (an abuse guard under the daily limit, as the concierge's per-minute limits are, D237).
- **The business-rules inventory (D267):** `docs/code/55-business-rules.md` comes with #656, not yet merged; its five rows for these settings follow there (#670).
- **Why:** Josh, 19 Dec: can a tester, host or partner type "how do I …" in Help and get how to do it? Search (part 1) finds the section; Ask Help puts the steps together across sections. Testers first, because they ask most and the risk of a wrong step is lowest there.
- **Replaces:** nothing. Adds to D91, D92, D239, D250 and D251.
