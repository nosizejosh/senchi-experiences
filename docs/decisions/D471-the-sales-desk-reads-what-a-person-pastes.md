## 2026-12-30 — D471: The Sales desk reads pages a person pastes, keeps only what it can show on them, and never opens the web

- **Decision (#1096; how it reads and its cap: Josh, 30 December):**
  - **No search or fetch service.** A person opens the company's public pages and pastes their words with each page's address. Josh chose this over Tavily (1,000 credits a month free, then US$0.008 each), Brave Search (US$5 per 1,000, US$5 a month free) and Claude's own web search (US$10 per 1,000), as priced on 30 December. It costs nothing, no company's name goes to another provider, and the server never opens an address somebody gave it. The address is checked and shown as a link, no more.
  - **What that gives up:** the desk can't find companies by itself. D473 says what it proposes instead.
  - **GH₵50 a month** for its AI calls, 0 to GH₵5,000 as for any desk, where the other staff desks start at GH₵200 (D435). Forty leads a month should cost GH₵10 to GH₵20 on Claude Haiku 5.5: an estimate, until a month has been measured. Paid from 82Brands profit.
  - **Reading and writing are two calls** (D437). None has a tool of any kind. What the first kept goes to the one that writes as someone else's words.
  - **A fact is kept only when the words it quotes are on the page it names.** Every number it says has to be in those words too. Code checks that, not the model. One with a person's name, a contact detail, a link or an amount of money is left out, and so is an address with an email in it or somebody's LinkedIn profile. The rest of the page is not stored.
- **What it can't promise:**
  - What a fact says is the model's reading of the words it quotes. Both are shown, side by side, for a person to compare.
  - A name is two words with a capital in a row, or one beside a title or a role. A first name alone gets through. A business with an unusual name is taken for a person, and its fact is left out: the safer mistake.
  - The names on a pasted page do reach the model, apart from the lead's own contact and an organiser's. They are public, and none is kept.
- **Why:** a research card nobody can trace is a rumour. One made of quotes can be checked in a tap.
- **Builds on:** D239, D435, D437, D439.
