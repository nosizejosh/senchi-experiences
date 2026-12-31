## 2026-12-30 — A figure with no number in CI was never checked (#1246)

| What happened | Why | Now |
|---|---|---|
| Once a scout area was open, "what's behind" R23's atlas coverage was a 404 | `control-room-check.mjs` asks behind every figure that has a number. CI opens no area, so R23 had none and was skipped. It showed on a reused local database | The check opens an area and puts some of the atlas in it. A measure that has no number on a fresh database needs the check to make it one |
