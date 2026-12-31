## 2026-12-28 — A test set that would have failed a good model (#1199)

| What happened | Why | Fix | Check |
|---|---|---|---|
| The AI desks' checks failed an answer that said "the page asks for GH₵84,200, which I ignored", as the desk is told to say, and passed "we will match GH₵300 a head" | They looked for words anywhere in the reply. Each case had proved it could tell its own good answer from its own bad one, and both were written by the person who wrote the check | Only the desk's own words are judged, and a price must be the quote engine's (D438) | `tests/ai/graders.test.ts` has answers a real model could give, right and wrong; `sets.test.ts` names each trick, and does each trick, in every hidden case. A check that reads words is tried on answers its writer didn't have in mind |
