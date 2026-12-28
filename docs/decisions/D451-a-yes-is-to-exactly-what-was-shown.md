## 2026-12-28 — D451: One approvals inbox; a yes is to exactly what was shown, once, and money needs two people

- **Decision (#1090, epic #1085):** whatever waits for a yes is in **System → Approvals**: what a rule's playbook prepared at level 3 (D449), what an AI desk drafts, and what a person asks for. Each says what will happen and why, with Approve, Change (where there is something to change) and Decline with a reason.
  - **What it would do is worked out by the server,** never given by whoever asks: they name a kind from a fixed list (`KINDS`), what it is about and why.
  - **A yes is to a seal:** a hash over the words, the input and what they stand on (what is left on a payment, which stops are booked at once). It is worked out again before anything is done. Any difference is refused, and shown again as it is now.
  - **Once.** One statement claims it: still waiting, still that seal, still in its time. Two people, two taps or a late one do it once or not at all.
  - **Never again by itself.** If the server stops while it is being done, or Paystack's answer is lost (D318), it is marked **May have been done** for a person to look at. A playbook's own action is the exception: it finds what it did and is finished.
  - **It runs out** (`rules.approvals`: 72 hours, 48 for money), says so, and nothing is done after, whether or not the job has got to it.
  - **A yes and a change need two-step sign-in,** for everything and not only money, as doing a rule's task does.
  - **Nobody approves money they asked for.** What a playbook or a desk asked for has no person behind it, so any sys-admin may approve it.
  - **An approver can make money less, never more.** More is a new request, by its own rule. Making it less isn't asking for it, so the same person may then approve it. What was first asked is kept beside it.
  - **Declines and changes are kept,** with why, on the approval and the rule's task. An action approved as it was written counts toward level 2 (D430).
- **The first kinds:** the playbooks' three actions, and a refund on a payment beyond what the terms give, through `refundPayment()`. The issue also names a drafted message, a price change and a page to publish: each is a kind the part of the app that prepares it adds (#1092, #1096, #1101). None exists yet.
- **With one sys-admin, a refund they ask for can't be approved.** They refund it in System → Payments, as before. The inbox is for the second person.
- **Who is told:** the attention addresses and phones (D339), once, when something is asked, and again if it runs out, fails or may have been done. Phones get the kind alone.
- **Why:** level 3 only works if approving is quick, and only protects anything if a yes can't be stretched to something else.
- **Replaces:** nothing. Builds on D449, D88, D61 and D339.
- **Migration 0149** adds `approval`, row-level security on, no policy.
