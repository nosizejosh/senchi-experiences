## 2026-12-31 — A scout's new answer was kept on the phone and refused by the server (#1307)

| What happened | Why | Now |
|---|---|---|
| The gate in a pack never arrived, and the pack wasn't sent | The PATCH route lists every answer of a pack by name, strictly. The unit tests ran `checkPack()`, which knew it | `scout-phone.mjs` fills the gate with no signal and reads it back from the database; `docs/code/74-scouts.md` says to add a new answer in both |
