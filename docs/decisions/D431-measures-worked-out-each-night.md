## 2026-12-27 — D431: The rules' measures are worked out on a schedule, equal Reports, and say why when they can't be

- **Decision (#1087, D430):** each measure the rules name has one function. The jobs keep its answer in a new table, `rule_measure`, by organisation, day and part, with what a share is of and when it was worked out.
  - **Two kinds.** Those over dates are worked out each night at 04:17 to the end of the day before. Those of how things stand (R6, R14, R17, R26, R32) are read each hour for today.
  - **The night does the last 35 days again,** a setting (7 to 120) in System → Rules, How the rules work. A refund or a bank transfer entered late so puts right the days it touches. For anything older a sys-admin can ask for the days by hand.
  - **The money is Reports' (D370):** the same dating and the same sum, `totalsRows()`, so over whole months the two give the same pesewas. "What guests spent" is takings less refunds.
  - **No value has a reason, never 0,** and the database refuses a row with both or neither. Twelve rules still say **Pending a measure** because the part of the app they count isn't built (#1091, #1095, #1102, #1109, #1110, #1112, #1113, #1125, #1126).
  - **For the whole platform,** and for each host too where Reports has the figure (what is kept, refunds). Only sys-admins read it, through the server.
- **What the plan left open, chosen here:**
  - R4: sales leave out the taxes in them; "on margin" also leaves out what partners and hosts are owed. For the accountant to confirm.
  - R5 for one partner: a refund goes to the stops that fell through, by price, or over them all when none did, whatever the reason for it.
  - R7: a company's share of 82Brands' margin as Home works it out (D188), since Kept isn't known for one booking.
  - R11: a guest is a phone number, else an email. R12: only trips whose people are still kept count, on both sides.
  - R18 and R16 are over 90 days; R20 counts from the stop's day, still waiting ones included.
  - R36: a booking an assistant made is the channel `agent`; one with no source is direct.
- **To know when reading R1:** until a host is paid from the payout list (D328, off by default), all of its own stays' money counts as kept, as it does in Reports. R1 then looks better than it is.
- **Why:** a rule needs a number that is the same whoever looks, and a 0 that means "nobody knows" would either raise a false alarm or hide a real one.
- **Replaces:** nothing. In D430, "Raising a level" is now **How the rules work**, with both settings.
- **Migration 0140** adds the table, row-level security on, no policy.
