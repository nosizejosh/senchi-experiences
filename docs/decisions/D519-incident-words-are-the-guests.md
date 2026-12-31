## 2026-12-31 — D519: What we typed about an incident is in the guest's copy of their data, and goes as they are forgotten

- **Decision (#1292, epic #1085):** one setting in **Trip days** → Settings, "What we type about an incident, when a guest asks for their data or to be forgotten", **off** to begin with. On:
  - **Their copy** has each incident on the bookings they made: the kind, the day, the stop, and everything typed about it (the messages to them and whether each was sent, notes, why a refund was asked for, how it ended). Never who typed it, the partner, or whose doing it was.
  - **Forgetting them clears those words in the same transaction**, both when they ask and in the monthly retention job. The kind, the stop, the times and whose doing it was stay. System → Guests and data says so before anyone types FORGET.
  - **Nothing typed afterwards is kept:** on a forgotten guest's incident a note or message is refused, a close keeps no words, and a refund can still be asked for but without the typed reason.
- **Off,** as before: the copy leaves incidents out, and the night's tidy clears the words. The tidy stays in both cases.
- **All the typed words, not only the messages:** the issue names "the kind, the day, and the messages we sent them"; Josh asked for what the duty person typed. A note is about the guest's trouble, so it is theirs too. A note may name a driver or a partner's person: read the file before sending it.
- **Why a switch:** it changes what leaves the building in a guest's copy. **Turn it on** once you have read one copy on staging.
- **Replaces:** in D476, "it goes the night after the guest is forgotten", where the setting is on.
- **Migration:** none.
