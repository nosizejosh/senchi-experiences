## 2026-12-30 — A model that thinks can use up its tokens and say nothing (#1280)

| What happened | Why | Now |
|---|---|---|
| In the Sales desk's first real run, nine of 67 cases came back empty and others stopped in the middle of a word; two of those passed | Haiku 5.5's thinking counts toward `max_tokens` (800), and the adapter never read `stop_reason`. The stand-in model never thinks, so every check was green | Room to think on top of the words; an answer that stopped part way is no answer (`models.test.ts`, three providers). A new model: read its migration guide, and run a set before relying on it |
