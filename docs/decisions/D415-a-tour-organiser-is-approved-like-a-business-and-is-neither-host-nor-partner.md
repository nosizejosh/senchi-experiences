## 2026-12-27 — D415: A tour organiser is approved like a business, and is neither host nor partner

- **Decision (Josh, #892; canvas "Organisers", chosen row):** someone who brings their own people (old students, a church, families visiting home) applies at `/organise` and, once a person at 82Brands approves them, has a public page `/o/<slug>` with their trips.
  - **The account** is an organisation with an application of kind `organiser`: the same table, review, emails and audit as a business that signs itself up (D291). Approving it makes it neither host nor partner, so every back-office route refuses it without a rule of its own. It joined as `organiser` (D25).
  - **They fill in their own page**: a name, a photo of their face, a line, who they take out, a number to ring and whether they hold a licence, with the page drawn as they go. The number is only for 82Brands.
  - **82Brands speaks to them and sees their ID first.** The page says so, so the approval has a tick for it. After approval the name, address and photo are locked; the line and who they take out can change.
  - **A sys-admin with two-step sign-in can pause them,** with a reason they are emailed. At once their page and photo close and nobody new joins; people already in keep their plan and anything they've paid.
  - **Guests read the site's name,** not 82Brands, which stays in the legal lines (Josh, 27 December).
- **Off by default** (`rules.organisers`, System → Groups and split payment). It stays off on the live site until the lawyer has read the organiser agreement and the new paragraph of the privacy notice.
- **Not in this slice:** the organiser's share of a trip and their earnings page (#992).
- **Why:** they send us groups we don't reach. A back office would show them net rates and other people's guests, and a new kind of account would need its own checks on every route.
- **Builds on:** D25, D88, D291, D323.
