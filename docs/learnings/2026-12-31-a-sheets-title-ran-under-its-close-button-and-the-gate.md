## 2026-12-31 — A sheet's title ran under its close button, and the gate passed (#1284)

| What happened | Why | Now |
|---|---|---|
| On a phone a long title went under the close button | Nuxt UI lays the button over the header. Axe measures names and contrast, not what covers what. The one-off `pe-14` fixed one sheet, on a phone only: from 640 px `sm:px-6` took the room back | The room is in `app/app.config.ts`, for both widths. `ui-sweep.mjs` opens a slideover and a modal with a long title, and the smoke test runs it at both widths |
