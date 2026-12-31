## 2026-12-26 — D413: One more night after a weather change is at every stay the group is in, or at none

- **Decision (#914):** a group in two flats whose stop moves past the trip's last day is offered one more night at both.
  - **Priced together:** each stay for those of the group it is for (D363), at that night's own price. The guest sees one difference, and "F1, the big flat and Cabin for two: one more night each".
  - **Room at both, or it isn't offered.** The server's answer names the one that is full ("Cabin for two has no room for one more night."); the guest's card shows only what is on offer, as before (D359).
  - **Each supplier is asked once,** for its own stays only, whatever number of them it runs. A partner never reads the name of another's. One no ends it, as before.
  - **Held, paid and booked together** on the last yes. Each stay gets its own line for its own few, at its supplier's rate that day (D261), so the trip still moves to another day afterwards (D364).
  - **A stay that ended before** isn't lengthened: one left out when another got the extra night, before this.
  - **One asked before this, for the first of several stays,** ends on the last yes with nothing charged, and can be asked again.
  - **Two stays that say nothing about shares** (booked before D363, or changed by staff) are each counted for everyone, as a move counts them, and both get the night.
- **Why:** the night was added at the first stay only, so since D363 it wasn't offered at all, and the group was told to ask us. Before that, it was offered and half of them had no bed.
- **Replaces:** in D363, "One more night after a weather change isn't offered to a group in more than one stay". In D364, "another stay on the same trip, which didn't get the extra night" is now only a booking changed before this.
- **Not here:** two stops on a last day that each ask for one more night (#901).
- No migration: the nights are kept in `weather_change.priced.nights`, with `stay_line_id` the first of them. A change for one stay is kept as it always was.
