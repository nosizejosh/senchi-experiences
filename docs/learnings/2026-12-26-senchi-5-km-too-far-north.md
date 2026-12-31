## 2026-12-26 — Senchi 5 km too far north (#975)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| Travel times, the weather and Near you's town were for a point near Atimpoku, not Senchi | The seeds' point was typed in and never checked against a map or with Josh, and the town list was then made to agree with it | The retreat's own point (kept to about a kilometre, since a stay's point is public) and the town's; the seed corrects a saved product only if it still has the old one | Josh's pin; now `near-map.test.ts` checks the retreat and the partners against the town |
