## 2026-12-27 — A small helper took its whole file to the planner (#892)

| What happened | Why | Fix | Check |
|---|---|---|---|
| The planner opened from a shared link went to 205,682 bytes of JavaScript, over its 204,800 (D53), after two pull requests that each passed alone | The planner needed 20 lines from the organisers' file; the bundler sends the whole file, and what that file imports, to every page that uses any of it. Every extra file also costs about 300 bytes of its own, even one of 51 bytes | The helper moved into a file the planner downloads already (`useGroup.ts`): 2,147 bytes more than develop became 205 | Lighthouse in the smoke test (`resource-summary:script:size`) |
