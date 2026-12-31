# 87 Review replies: answering what guests write, and the Google step

Decision D492 (#1098). Ratings themselves are in [34](34-bookings.md#ratings-after-the-trip-742-d334-d335), the inbox in [76](76-playbooks.md#the-approvals-inbox), the clock's limit is rule R29's ([71](71-rulebook.md)). For people: [09 Ratings](../manual/09-catalogue.md#ratings).

## Files

All in `layers/booking/`, beside the ratings.

| File | What it does |
| --- | --- |
| `shared/utils/reviewReply.ts` | Pure: the settings (`rules.review-replies`), `googleLink()`, `offersGoogle()`, `draftReply()`, `replyProblem()`, `fillReply()`, `replyState()` |
| `server/utils/reviewReplyRead.ts` | `unanswered()`: what guests wrote that nobody has answered. The one place that says so, for the drafts, the inbox, R29's measure and the control room |
| `server/utils/reviewReplyWork.ts` | The job `lookAtReviews()`, `markReplySent()`, `askReplyAgain()`, what the ratings page shows |
| `server/utils/reviewReplyApproval.ts` | The inbox's kind `review_reply` |
| `server/utils/reviewReplyNudge.ts` | `afterRating()`: what a saved rating wakes |
| `server/utils/reviewReplyLink.ts` | A host's Google link, and `googleStep()` for the guest's page |
| `server/utils/reviewReplyForget.ts` | Clearing our words with the guest's, and their copy of them |
| `app/components/ReviewReplyLine.vue`, `ReviewReplyLink.vue` | A reply's state on Catalogue → Ratings; the link in Settings → Booking rules |

Nothing in these files sends or writes to `trip_rating`: `review-reply.test.ts` reads them to be sure.

## A reply's life

`review_reply` has one live row a booking (`review_reply_live_idx`). `covers` says what it answers: each rating, when its words were written (to the microsecond, spelt in the database) and the stars it was drafted for. Nothing else counts as answered by it, and `stillAbout()` compares it with what waits now.

| `status` | Means |
| --- | --- |
| `written` | Waits for a yes, or was declined: its approval says which. Not in the inbox (run out, cut off, switched off for a while): the next look asks for it again while the words are unanswered |
| `ready` | Approved. Copied and sent by a person, or taken back to the inbox (`ask`) |
| `sent` | Somebody says they sent it |
| `dropped` | The guest changed what they gave, or was forgotten: its words are cleared, unless it was approved. That one may have gone a minute before, so **I sent it** still counts, for what it covers |

A rating's words are answered once a reply that covers them is `sent`, or was declined (`SETTLED`). **A `ready` one isn't an answer.** Declined words stay settled after the guest writes more; words of a dropped, undeclined reply don't. Changed stars on settled words ask for nothing new.

`draftFor()` takes the booking's row lock, the one `rateTrip()` takes, and reads what waits under it, so a word saved at that moment is either in the draft or makes the next one. `copy()` asks `stillAbout()` once more.

## When it runs

- **At once:** `rateTrip()` calls `afterRating()`, which sends the job `bookings.review-replies` for new words or other stars on them, and `rules.corrective-actions` for stars at or under that setting (R19). Through the queue, so the guest waits for neither, and a rating is kept when there is no worker.
- **Each hour** at 37 minutes past, for what a stop missed and for yeses that ran out. At most 50 bookings a turn.
- **Switched off,** it returns at once, and the inbox's own job closes what waits.

Words count only if replies were on when they were written: `unanswered()` reads the setting's history (`rulesEras()`).

## R29

`review_reply` is read each hour (`now: true`): the hours the oldest unanswered words have waited, a part of an hour counting as one, and `bottom`, how many bookings wait. No value while replies are off (`replies_off`) or nobody waits (`none_waiting`); neither counts against the rule. The job works it out again each time it runs, and `markReplySent()` at once. A no in the inbox wakes the job (the kind's `declined`).

R29's tile has two measures of different ages (D431): `review_asked`, worked out each night, leads, and this is its `reply`. `controlRoom.ts` holds each to its own freshness.

## The Google link

Kept as the platform setting `review-link@<organisation id>`, with its changes in `setting_change`. It isn't a rule group: a group's fields are numbers and choices, and a host rule falls back on the platform's, which this must not. `googleLink()` lists Google's addresses. Add one there, with a test for a look-alike.

## Routes

| Route | Who | What |
| --- | --- | --- |
| `GET /api/bookings/:code/ratings` | the booking's link | Now with `google`: `{ url, host }`, or null |
| `GET /api/host/:slug/ratings` | the host's members | Now with `replies`, by rating id: state, times and why declined; never the words |
| `GET`, `PUT /api/host/:slug/review-link` | members read; the owner or a sys-admin saves, with two-step sign-in, a reason and the version read | The host's Google link |
| `POST /api/admin/review-replies/:id` | sys-admins | `{ action: 'sent' }`; `{ action: 'ask' }` puts a declined or approved one back in the inbox |

Approving, changing, declining and copying are the inbox's own routes.

## Checks

`tests/unit/booking/review-reply.test.ts`; "a yes does what was shown" in `one-way-doors.test.ts` (what the kind may reach); `scripts/review-reply-check.mjs` (smoke, rules group), with axe at both sizes.
