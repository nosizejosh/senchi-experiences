## 2026-12-26 — A toast with nothing in it (#978)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| On a shared plan's page, a refusal showed an empty message; the hunt's page copied it | `useGuestToast().add()` took an object, and three callers gave it the words themselves. Types aren't checked in CI, so nothing said so | It takes plain words too | Walking Go hunts' test plan by its steps; now `hunt-flow-check.mjs` reads the words after a refusal |
