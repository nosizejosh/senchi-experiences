## 2026-12-28 — Words for a screen reader pushed the app's header off the screen (#1109)

| What happened | Why | Fix | Check |
|---|---|---|---|
| On a phone, tapping a cell of the atlas's grid slid the back office's own header away, with no way to scroll it back | Each cell's `sr-only` words are placed absolutely, and nothing between them and the app's fixed frame was `relative`, so they stretched the frame past the screen, below the panel that scrolls. `scrollIntoView()` then scrolled the frame. The page's own check and axe passed: neither looks at what else moved. It showed in a screenshot, and in `ui-sweep.mjs` | The cell is `relative` | `atlas-check.mjs` reads that nothing which can't be scrolled back has moved. `ui-sweep.mjs` at phone size finds the same on any page: run it before calling a dashboard page done |
