---
title: Audit log (System → Audit log)
order: 6
audience: [sys-admin]
---

# Audit log (System → Audit log)

**This is the old log.** Nothing has been written to it since System → Activity took over (D427). Look there first: [System → Activity](43-system-activity.md). This page is for what happened before.

For sys-admins, at `/admin/82brands/system`. Every recorded action until then: sign-ins and account changes, organisation changes (created, kind changed, host requested), payments, refunds and payout approvals, emails.

## Reading it

| Column | Shows |
| --- | --- |
| **When** | Date and time (your browser's time zone) |
| **Who** | The person who acted (name and email); "System" for automatic actions; "Deleted user" if the account is gone |
| **Category** | `auth`, `organization`, `payment`, `email` |
| **Action** | What happened, e.g. `kind_changed`, `refund_requested`, `payout_otp_finalize` |
| **Target** | What it happened to (type, and its ID underneath) |
| **Status** | success, failure or pending |

Click the **⌄** at the start of a row for details: the event ID, IP address, full target ID and any recorded details. Details never include passwords, OTP codes, card numbers or guests' contact details.

## Finding things

- **Category buttons** across the top: All, Auth, Organisations, Payments, Email.
- **Search** matches the action, the target ID or the acting person's email.
- **Status** filter: success, failure, pending.
- **Sort** by clicking a column heading (When, Category, Action, Target, Status). Click again to reverse. Sorting covers all events, not just the page you see.
- **Rows per page** and the page buttons are at the bottom.

## When to look

- For something that happened before Activity began. For anything since, and after an incident ([Security](05-security.md)), use System → Activity.
