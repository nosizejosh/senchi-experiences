## 2027-01-01 — D540: The week's field reports are sorted by the Supply desk, without guests' or safety reports

- **Decision (#1328; #1108 and D495 left it for later):** each Monday the Supply desk puts last week's field reports in groups by what they are about. A sys-admin reads the groups in **Trip days → From the field**, each with its reports, and can sort the last seven days at any time. Off until it is switched on in System → Scouts, and the desk has its own switch, tests and cap as well.
  - **It is a draft.** It answers, closes and tells nobody anything. **I've read it** folds it away.
  - **Two kinds go to the model: about a partner, and about our site or app.** A guest's problem and a safety report never do. They can say who somebody is or how they are, and nothing takes that out of words. They are listed under **Not read by AI**, so every report of the week is on the page. This is code, not a setting (D193). The issue asks for the week's reports with no kind left out: **for Josh to confirm.**
  - **What it gets:** the note alone, as somebody else's words, with no tool (D437). Phone numbers, emails and codes are taken out, and so are Ghanaian day names and the names of the scouts who wrote and of guests with a trip that fortnight. Never who wrote it, where, when, or a photo. A name we don't know can still get through: the form asks for none.
  - **Only what reaches us while it is on** (D267). The privacy notice says it happens, in the part for businesses scouts visit.
  - **What is kept is the last sorting alone:** the reports' ids and the desk's headings, never a word a scout typed. A heading with a figure, a price, a link or what looks like a name isn't kept; its reports still go together, as **These go together**. The next one takes its place, and after 28 days it goes by itself, before any report's own words can.
  - **Sys-admins only:** whoever is on duty may not read every kind (D495).
  - **When it can't,** the page says why, every report is listed, and the work is left as a task (D435).
- **How:** one record in `platform_setting`, `field-reports.week@<organisation id>`, as D520 keeps its pairs: no table and no migration for one thing that is replaced each week. Its instructions are `supply.reports`, with nine cases in the Supply desk's test set (D436).
- **Why:** a count by kind says there were six reports about partners. It doesn't say that four of them were the same thing at four places.
- **Extends:** D435, D436, D437, D495.
