## 2026-12-31 — A link to pin a gate opened with no way to pin it (#1307)

| What happened | Why | Now |
|---|---|---|
| The form was missing from the link we send a partner, and only there | `canEdit?: boolean` was left out by that page, and Vue reads a boolean prop nobody passed as `false`, not as undefined. `canEdit !== false` was then false | `withDefaults(…, { canEdit: true })`. `gate-check.mjs` opens the link and uses the form |
