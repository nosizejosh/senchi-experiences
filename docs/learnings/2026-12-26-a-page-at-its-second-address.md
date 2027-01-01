## 2026-12-26 — A page at its second address (#863, #950)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| Past midnight a stay's page moved its nights on and never said so; any other nights picked there drew the page again at `/experiences/…` | `/stays/:slug` is an alias of the experience's page, and `router.replace({ query })` without a path goes to the page's first address, which Nuxt draws as another page | The path goes with the query. On a page with an alias, never replace the query alone | `scripts/flow-check.mjs` (open past midnight), on its first run |
