## 2026-11-29 — Git on Josh's machine

| Symptom | Cause | Fix |
|---|---|---|
| `git pull` in Ubuntu: "Could not resolve host: github.com" | WSL has no network on this machine ("networkingMode None") | Use Sourcetree or PowerShell for git; never WSL |
| `git checkout master` in WSL lists every file as `M` | WSL reads the Windows checkout's file modes and line endings differently; nothing changed | Ignore it, and never commit from WSL |
| Sourcetree Pull: "Your local changes … would be overwritten by merge: docs/paystack-test-guide.md" | A file edited by hand locally that a merged pull request also changed | **Stash**, then **Pull**. Changes to docs go through pull requests, not local edits |
