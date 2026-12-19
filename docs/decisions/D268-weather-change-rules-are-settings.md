## 2026-12-19 — D268: The weather change's calls are settings in System → Weather, on one pattern for every business rule
- **Decision (#651, D267):** the calls D261 built in are settings in **System → Weather**, each defaulting to how it was built:

  | Setting | Default (as built) | Choices or bounds |
  | --- | --- | --- |
  | A payment after a change's deadline, or a second one for the same change | Refunded in full by itself (as D71) | Refund by itself, or raise it for the host's owners and admins to refund |
  | Groups paying in shares | Not offered (#642) | Off; "on" is refused until #642 builds it |
  | Time to pay a dearer change after the last yes | 24 hours | 1 to 72 hours |
  | …but never later than this before the stop (as it stands, and the new one) | 2 hours | 0 to 24 hours |
  | What a swap gives back for the dropped stop | Its own terms on the day | Its terms, always in full, or a set percentage (0 to 100) |
  | Indoor swaps offered | 3 | 0 (off) to 5 |
  | Times a stop can move to the next day | 1 | 0 (off) to 2 |

  - **One pattern for every group of rules (#650):** a group is a list of fields (a whole number with a unit and bounds, or a choice) with defaults (`layers/shared/shared/utils/ruleSettings.ts`), stored as the platform setting `rules.<group>` and saved through one pair of routes, `GET` and `PUT /api/admin/rules/:group`, as the tax and code settings are (D170, D215): a sys-admin with two-step sign-in, every field present and in bounds (422), a reason, the version read (409), one save at a time, the `setting_change` history and the audit log (`rules.settings_changed`). A stored value that fails the check is ignored whole. System shows a group with `<AdminRuleSettings group="…">` beside the rule it changes; each process keeps a group 15 seconds.
  - **Forward only:** a change keeps the rules it was asked under (`weather_change.rules`, a snapshot when asked); its deadline, the swap's refund on the last yes and what happens to a late payment follow the snapshot. A change asked before this has none, which reads as the defaults, the code's values then. What's offered (swaps, the next day) follows the rules of the moment.
  - **Raise it for the host:** the payment stays until a person refunds it. Josh is told (money attention, `refund_not_started`), the host's owners and admins are emailed once, and the booking's Weather changes card lists it with **Refund**: in full, once, two-step sign-in (`POST …/weather-changes/:id/refund` with `paymentId`; refund reason `late_payment`). A choice that can't be made yet (shares on) is shown with why and refused by the server.
  - **More back than the terms give:** the guest gets it from the host's share; the dropped partner is still paid what its own terms keep (D84), so partners' money doesn't move with this setting. A percentage below the terms gives the guest less than the terms would.
  - **Owner:** the platform (System), as #651 asked. Whether hosts set their own weather calls is a later choice under #650.
- **Why:** Josh, 19 Dec: "they all should be configurable" (D267). The four calls were made in a chat while building #590; he would rather make them, and change them, himself.
- **Replaces:** D261's fixed 24 hours, 2 hours, three swaps, one next-day move, the terms-only swap refund and the automatic late refund, which are now the defaults. D261's As built gains a line pointing here.
