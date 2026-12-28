## 2026-12-28 — D443: Scout mode keeps everything on the phone first

- **Decision (#1103):**
  - **Scout mode** is `/scout/<organisation>`, built the way the host app is (D311): its own worker and manifest, one page that holds nothing about anyone and is kept on the phone, what the server gave in the phone's database, no Nuxt UI, colours from the design system's back office mode (D36). Scouts sign in by email.
  - **Everything a scout does goes into the phone first**, is shown at once, and is sent in the order it was done: now, when the signal returns, or by the browser with the app closed. That covers adding, changing, a visit, every answer of a pack, a photo added or taken off, and sending the pack or taking it back.
  - **What the server refuses is never dropped.** It stays as a card at the top of the list with what the server said, until the scout changes it, tries again or takes it off. Later things that need it wait behind it: nothing goes before the prospect itself, and a pack isn't sent while a part of it is held up. "Later" (signed out, too many at once, us being down) is not a refusal and keeps waiting.
  - **A change names what the phone showed for the answers it changes.** One that is something else on the server by then is refused with what it is now, and the scout sees both and picks. Different answers changed in two places both stay. This replaces D442's version number, which would have made a scout's own visit, sent a moment earlier, clash with their own change.
  - **What waits is one person's.** Each thing carries whose it is, and the server refuses it from anyone else. Another scout signed in on the same phone is told only that something waits. Signing out clears the phone, and says first when something hasn't been sent.
- **Why:** a scout stands where there is no signal, and a lost entry costs a trip back.
- **Also:** `clearHostPhone()` now clears both phone apps, so signing out anywhere does.
