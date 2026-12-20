## 2026-12-20 — D273: Shared plans' and albums' limits are settings, and an album keeps its own

- **Decision (#662, D267):** on D268's pattern, two groups in **System → Groups and split payment**, beside the split payment's own settings (D191), each defaulting to its value as built:

  | Group | Setting | Default (as built) | Bounds |
  | --- | --- | --- | --- |
  | `memories` | Photos and clips one person may add | 60 (D209) | 10 to 500 |
  | | Photos and clips an album holds | 300 | 50 to 2,000 |
  | | A photographer's set holds | 200 (#587) | 20 to 1,000 |
  | | A clip's length | 30 seconds | 10 to 120 seconds |
  | | A photo as sent | 10 MB | 2 to 25 MB |
  | | A clip as sent | 40 MB | 10 to 50 MB |
  | | The guest of honour's invite works for | 7 days (D258) | 1 to 30 days |
  | `groups` | People a plan's list can name | 200 (#100) | 10 to 200 |
  | | A surprise's stop opens before it starts | 30 minutes (D180) | 0 to 240 minutes, in 5s |

  - **Bounds narrower than the inventory's, and why:** a clip at most 50 MB (not 200): the file store takes no more in one upload on today's plan (D209), so a higher setting would only fail at the upload; a list at most 200 people (not 1,000): the list sets the group's size, and a day is priced for at most 200 guests.
- **An album keeps the limits it was made under:** its first photo or clip writes System's limits then onto the plan (`group_plan.memory_rules`, jsonb, nullable, additive; migration 0080), and every later add, the album's page, the phone's own checks and the invite read them (`albumRules()`). An album with items from before has none kept: it reads as the defaults, the code's values then; an empty album follows System's of the moment until its first item. A kept value stands if bounds narrow later (`rulesAsMade()`, D272).
- **The list limit stops adding, nothing else:** a list already longer than a lowered limit keeps its names and can still be edited; the group's size is never capped by it (only by the quote engine's 200, `GUESTS_MAX`). Its top bound is its default, so it can only be lowered.
- **A surprise keeps its minutes:** making a surprise writes System's minutes onto it (`group_plan.surprise.openBefore`, inside the existing jsonb: no migration), and the guest of honour's link, the sheet and the group page read them; one made before has none and keeps 30.
- **An emptied album:** one that had items from before this change and lost all of them counts as empty again, so its next first item takes System's limits of the moment.
- **The words follow:** the refusals ("You've added 60…", "That clip is over 40 MB" and the rest, `limitWords()`), the add sheet's "Photos up to … MB, clips up to … seconds and … MB", the invite's "works for 7 days", the photographer's "(up to 200)", the list's "a plan can name 200 people" and the surprise sheet's "30 minutes before each" read the values. The album's invite page no longer names a number, and the privacy notice says the invite is 7 days unless 82Brands sets fewer or more, up to 30 (privacy-2026-12-20-a056404f).
- **Owner:** the platform.
- **Why:** Josh, 19 Dec: "any business rule should be configurable with sensible defaults" (D267). The sizes and counts were first guesses to test with real phones and groups (D209).
- **Replaces:** `MEMBER_MAX_ITEMS`, `GROUP_MAX_ITEMS`, `PARTNER_MAX_ITEMS`, `CLIP_MAX_SECONDS`, `PHOTO_MAX_BYTES`, `CLIP_MAX_BYTES`, `INVITE_DAYS` (D209, D258), `ROSTER_MAX` (#100) and `SURPRISE_OPEN_BEFORE_MIN` (D180), which are now the defaults.
