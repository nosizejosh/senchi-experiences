## 2027-01-01 — D520: A number and Meta's id for the same person are kept as a pair of keyed hashes, so STOP and START count for both

- **Decision (#1350):** when a notice carries both a guest's number and Meta's id for them, keep the pair: one row per id in `platform_setting` (`whatsapp.id:<hash>` → the number's hash). STOP and START are written for every hash of the person, and a reply ends their come-back rules under every one. A STOP kept under an id is copied to the number when a notice links the two.
- **Why:** somebody who hides their number sends STOP under the id alone, while we write to the number. The link is only in Meta's other notices, so it has to be kept from them.
- **Both ways:** a STOP from the number stops the id too, and a START from either clears both.
- **Not the column the issue suggested:** `whatsapp_stop` says who has stopped; the link has to exist before anyone does, and this chat had no migration. STOP is copied to each hash instead, so every reader stays one look-up.
- **Kept** as long as a guest's details (`guestMonths` as it was when last seen), from the last notice that carried it; forgetting a guest drops it. Either way a pair with a STOP stays until they START: without it their START, under the id alone, couldn't reach the number. No number or id is stored.
- **The privacy notice** says so, in a new sentence and so a new version.
- **Replaces:** in D510's notes, that a hidden STOP which quotes nothing is kept for Meta's id alone.
- **Migration:** none.
