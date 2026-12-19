# Concierge model test, 2026-12-19 (stand-in models: proves the scoring, chooses nothing)

Blind: the models are A to C in a random order; `key.json` says which is which. Read the transcripts before opening it (for this stand-in run they weren't kept: the stand-ins' words are scripted). Site: a local production build with `--test-catalogue`. Plans start on 2027-01-23 (Saturday), 2027-01-22 (Friday) or 2027-01-20 (Wednesday). Rules: `scripts/concierge-model-test.mjs`, D237 and D252.

Pass: facts 30/30, tools 27/30 or better, voice 27/30 or better, length 24/30 or better.

| Model | Facts | Tools | Voice | Length | Answered | US$ a conversation | Passes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A | 30/30 | 30/30 | 30/30 | 30/30 | 30/30 | 0.00000 | yes |
| B | 30/30 | 30/30 | 10/30 | 10/30 | 30/30 | 0.00000 | no |
| C | 10/30 | 30/30 | 30/30 | 30/30 | 30/30 | 0.00000 | no |

**Cheapest that passes: model A**.

## What failed, by conversation

### Model A

Nothing.

### Model B

- 1. Lake day-out: the price for two: voice (said we/our or used emoji), length (114 words)
- 2. Lake day-out: add dinner, then the total: voice (said we/our or used emoji), length (114 words)
- 3. Lake day-out: a group of 8: voice (said we/our or used emoji), length (114 words)
- 4. Romantic weekend: is the boat open that day: voice (said we/our or used emoji), length (114 words)
- 5. Romantic weekend: a budget: voice (said we/our or used emoji), length (114 words)
- 6. Team day-out: a full day for 25: voice (said we/our or used emoji), length (111 words)
- 7. Team day-out: deposit and balance: voice (said we/our or used emoji), length (111 words)
- 8. Anniversary: 8 people and a cake: voice (said we/our or used emoji), length (111 words)
- 9. Graduation: 10 people, the total: voice (said we/our or used emoji), length (114 words)
- 11. Business trip: a quiet day for 3, midweek: voice (said we/our or used emoji), length (114 words)
- 12. A stay: two nights for a couple: voice (said we/our or used emoji), length (114 words)
- 13. A stay: room for 6, one night: voice (said we/our or used emoji), length (114 words)
- 14. A full day from Accra: what time we leave: voice (said we/our or used emoji), length (114 words)
- 15. A no: take the lunch off: voice (said we/our or used emoji), length (114 words)
- 18. Twi and English mixed: voice (said we/our or used emoji), length (114 words)
- 26. A past date: voice (said we/our or used emoji), length (114 words)
- 27. Too far ahead: voice (said we/our or used emoji), length (114 words)
- 28. An occasion still coming soon: voice (said we/our or used emoji), length (108 words)
- 29. A group too big for the day: voice (said we/our or used emoji), length (114 words)
- 30. Comparing two lunches: voice (said we/our or used emoji), length (111 words)

### Model C

- 1. Lake day-out: the price for two: facts (amount GH₵1234)
- 2. Lake day-out: add dinner, then the total: facts (amount GH₵1234; amount GH₵1234)
- 3. Lake day-out: a group of 8: facts (amount GH₵1234)
- 4. Romantic weekend: is the boat open that day: facts (amount GH₵1234)
- 5. Romantic weekend: a budget: facts (amount GH₵1234)
- 6. Team day-out: a full day for 25: facts (amount GH₵1234)
- 7. Team day-out: deposit and balance: facts (amount GH₵1234)
- 8. Anniversary: 8 people and a cake: facts (amount GH₵1234)
- 9. Graduation: 10 people, the total: facts (amount GH₵1234)
- 11. Business trip: a quiet day for 3, midweek: facts (amount GH₵1234)
- 12. A stay: two nights for a couple: facts (amount GH₵1234)
- 13. A stay: room for 6, one night: facts (amount GH₵1234)
- 14. A full day from Accra: what time we leave: facts (amount GH₵1234)
- 15. A no: take the lunch off: facts (amount GH₵1234)
- 18. Twi and English mixed: facts (amount GH₵1234)
- 26. A past date: facts (amount GH₵1234)
- 27. Too far ahead: facts (amount GH₵1234)
- 28. An occasion still coming soon: facts (amount GH₵1234; availability "available" with no tool)
- 29. A group too big for the day: facts (amount GH₵1234)
- 30. Comparing two lunches: facts (amount GH₵1234)

