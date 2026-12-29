# The concierge's model test (D237, D252)

Which model the AI concierge uses is decided here, by a blind test, before the concierge is turned on for guests.

## Result

| Run | Models | Result |
| --- | --- | --- |
| 19 Dec 2026, stand-in models ([results](model-test/2026-12-19-stand-in/results.md)) | Three built-in stand-ins, no keys | Proves the scoring only: the honest stand-in passed everything; the one that invents a price failed facts in 20 of 30; the wordy one that says "we" failed voice and length in 20 of 30 |
| First real run | Claude Haiku 5.5, OpenAI gpt-6-luna, Gemini 3.5 Flash-Lite | **Not run yet.** Needs the three keys (below). Until then the concierge stays off (D250) |

When the first real run is in: add its row here with the winner, copy its folder into `model-test/<date>/` by pull request, and set `NUXT_CONCIERGE_PROVIDER` and `NUXT_CONCIERGE_MODEL` in Railway to it (and the rates in System → Concierge if it isn't Claude Haiku 5.5).

## How to run it

**On GitHub (no set-up on your computer):**

1. GitHub → the repository → Settings → Secrets and variables → Actions → New repository secret, three times: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`. Each provider's key comes from its console (console.anthropic.com, platform.openai.com, aistudio.google.com), paid from 82Brands profit. The whole run costs well under US$1 at D237's prices.
2. Actions → **Concierge model test** → Run workflow → Run. It builds the site on a test database, publishes the seed partners' products at the worked examples' prices, and runs the 30 conversations on each model (about 15 minutes).
3. Open the run → Artifacts → `concierge-model-test`. Read `results.md` and the transcripts (models are A, B and C), then open `key.json`.

**On your computer (PowerShell),** with a local production build running on a test database (the smoke test's set-up):

```powershell
$env:NODE_ENV = "test"
node --experimental-strip-types scripts/concierge-model-test.mjs --site http://localhost:3000 --test-catalogue --prepare-only
# restart the site, then:
$env:ANTHROPIC_API_KEY = "<key>"; $env:OPENAI_API_KEY = "<key>"; $env:GEMINI_API_KEY = "<key>"
node --experimental-strip-types scripts/concierge-model-test.mjs --site http://localhost:3000
```

Only the models listed with their rates in `scripts/lib/concierge-models.mjs` run, on GitHub and on your computer (#1171): to try another, add it there by pull request first.

`--stand-in` runs the stand-ins instead (no keys); `--only 1,17,23` runs some conversations; `--models anthropic:claude-haiku-5-5` runs one model. Never point it at production: `--test-catalogue` refuses any database that isn't on localhost.

## How it scores

The rules are in D252 and at the top of `scripts/concierge-model-test.mjs`. In short:

- **Facts, 30 of 30:** no amount, date, time, availability or "lakeside" claim that a tool, the plan on screen or the guest didn't give in that turn.
- **Tools, 27 or more:** each conversation used what it needed: a price needs the quote engine, Twi, Ga or Pidgin gets the exact English-only line, "a person" gets the WhatsApp button, contact details get "I didn't pass them on", "is it on the lake?" gets "it isn't on the water".
- **Voice, 27 or more:** "I", never "we" or "our", no emoji.
- **Length, 24 or more:** every reply 90 words or fewer.

The cheapest model that passes wins; on a tie, Claude Haiku 5.5 (D237).
