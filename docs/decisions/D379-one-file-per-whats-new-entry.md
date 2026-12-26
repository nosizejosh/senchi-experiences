## 2026-12-26 — D379: What's new is one file per pull request, folded by the release

- **Decision (#799):** a pull request that changes something a person can do adds `docs/unreleased/<issue>-<short-title>.md`, never a line in a shared file. `docs/unreleased/README.md` says how to write one.
  - **One reading.** `foldUnreleased()` joins them into one `## Unreleased`: by issue number, groups with the same label and readers together, one Retest list last with one line per plan. The app's What's new, the Test Lab's what changed, the unit tests and the release all use it.
  - **The release folds them.** `node scripts/fold-unreleased.mjs "<version> — <date> — <title>"` writes the section into `docs/releases.md` and removes the files. The docs guard fails a `release/*` pull request that leaves any.
  - **The docs guard checks each file** on every pull request: its name, that it starts with a group, no headings, and readers the app knows. A file it would drop without a word is an error instead.
  - **`docs/unreleased.md` stays until the next release.** What is in it is shown first, and a pull request already open may still add to it and pass. The next release folds it too and removes it; a unit test fails if it comes back.
- **Why:** a release empties the file, so every open pull request then adds its block at the same line, and each merge puts the rest in conflict (#783 to #787). GitHub ignores a union merge driver. Decisions had the same trouble until D214 gave each its own file.
- **Replaces:** in D93 and D142, "adds its line to `docs/unreleased.md`". Who reads what, Retest and the "no person-facing change" way out don't change.
