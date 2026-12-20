## 2026-12-20 — D275: Ask Help's settings move onto D268's rules pattern

- **Decision (#670, D267, D268, D269):** Ask Help's settings are stored as `rules.ask_help` and shown in System → Concierge as `<AdminRuleSettings group="ask_help">`, the same card as the other business rules. They are saved through `PUT /api/admin/rules/ask_help` (two-step sign-in, a reason, the version read, history, audit `rules.settings_changed`). The settings, their defaults and their bounds are unchanged:

  | Setting | Default | Bounds |
  | --- | --- | --- |
  | Monthly cap (from 82Brands profit; 0 turns Ask Help off) | GH₵100 | GH₵0 to GH₵5,000 |
  | Email the attention list at | 80% | 10% to 99% |
  | Questions a person may ask a day | 20 | 1 to 200 |
  | Offered to testers / hosts / partners | on / off / off | on or off |

- **Kept values:** migration 0081 copies `help.ask` into `rules.ask_help`, with true and false becoming the choices "on" and "off". It also copies the setting's history under the new key, so **History** still shows earlier changes. It adds rows only; `help.ask` and its history stay, so the old code keeps working until the new code is deployed. A change saved through the old screen between the migration and the deploy would not be carried over. The window is minutes, and the card's history shows what is in force.
- **Removed:** `PUT /api/admin/ask-help` and the card's own form, review dialog and history. `GET /api/admin/ask-help` keeps the switch, the month and the questions and no longer sends the settings' labels, bounds or history. `ASK_HELP_BOUNDS`, `ASK_HELP_LABELS`, `askHelpWithDefaults`, `askHelpProblems` and `askHelpDiff` are gone; `askHelpSettingsOf()` turns the rules back into the true/false settings the code reads.
- **New unit:** `cedis` (whole cedis, shown "GH₵150"), so the cap stays in whole cedis as stored.
- **No steps:** the old screen's steppers (50 cedis, 5%) were only on the screen. The server accepted any whole number, so the rules have no step: a step could refuse a value already saved.
- **Still fixed (D269):**
  - Guests stay off until D239's answer, so guests are not a setting; a line under the card says so.
  - Six questions a minute per person: an abuse guard (docs/code/55 section 3).
  - The size and wait of one call: question length, sections sent, characters, tokens, answer length and 20 seconds (section 4).
  - The 30 days questions are kept: this goes with the retention batch (#664, section 2).
- **Why:** one way to change, review and audit every business rule (D267). Ask Help was built before D268's pattern existed (#666), with its own form and route.
- **Replaces:** D269's own settings route and form. What the settings do is unchanged.
