## 2026-11-29 — Josh's machine (Windows)

- The test guide's commands were bash `curl` with multi-line JSON in single quotes. That doesn't paste into PowerShell, and WSL there reports "falling back to networkingMode None", so it has no network. Prefer browser-based admin tools (System → Payments) or PowerShell-native commands in instructions for Josh.
- Sourcetree shows `master` behind `origin/master` after each merge on GitHub until you **Pull**. Merged branches stay listed until deleted.
