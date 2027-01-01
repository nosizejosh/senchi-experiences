## 2026-12-31 — D521: A check asks the server which build it runs

- **Decision (#1362):** `requireFreshBuild()` also reads `/api/health` on localhost and refuses a server running a build older than `.output`. The reply has `built`, the `date` in `.output/nitro.json` as the server read it when it started; null on a dev server and in production.
  - A server that doesn't send `built` was built before this, and one whose health check answers 500 has had its files built over: both are refused.
  - Nothing listening passes, since several checks start their own server.
  - `FRESH_BUILD_SKIP=1` turns both halves off, as before, so the smoke test's groups are unchanged.
- **Why:** after a rebuild a server that was never restarted went on serving the old code, and a rerun tested that. The stamp of D64 (version and commit) can't tell two builds apart here: a local build has no commit.
- **Replaces:** nothing; adds to D138.
- **Migration:** none.
