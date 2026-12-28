# 70 Tour organisers

Someone approved to run group trips has a public page and shared plans open to join by link (#892, D415 to D418). Everything is in `layers/organisers/`; the plan itself is `layers/groups` ([44](44-groups.md)). Off unless `rules.organisers` is on (System → Groups and split payment).

## The account

- An organisation with `org_application.kind = 'organiser'`, and `organiser_profile` (0130) for what its page shows: photo, line, who they take out, the agreement's version and the pause. RLS on, no policy: only the server reads it.
- `organiserOf(userId)` finds the caller's own; the first save turns the empty business of someone who just signed up into one, or makes one. The form for businesses (`/api/org/application`) refuses this kind, and the other way round.
- `isLive()` is the one test: the switch on, approved, not paused. Each request asks it.
- Approval is `decideApplication()`; for this kind it doesn't call `setOrgKinds()`. The pause is `POST /api/admin/organisers/:id/pause` (sys-admin, two-step sign-in, a reason they are emailed). Opening, closing, pausing and each look at the numbers call `trace()` ([69](69-traceability.md)), without the words of a reason or a number.
- Photos are drawn again as 480-pixel WebP and stored at `organisers/<org>/<id>.webp`. `GET /api/organiser-photo/…` serves one to anyone while the page is live, else to them and sys-admins. Removing an applicant deletes it (#729).
- **Removing an approved one (#1071, D459):** the same route and function as an applicant (`POST /api/admin/organizations/:id/remove-application`, `removeApplicant()`), only while paused (`not_paused`), with nobody else on a trip still to come (`trips_to_come`) and nothing left to earn or be paid (`share_to_come`, D429). `leaveShare()` keeps the name and tax number of someone who was ever paid, on a row with no organiser, account or link; else the row goes. `look()` holds every refusal and runs twice: alone, then, once `forgetAlbumPeople()` has taken their album photos, inside the one transaction that does the rest. There `leavePlans()` closes their plans, takes `organiser_id` and `opened_by` off them, and the opener leaves: name, number, key, comments, wishes, hunts, and a title with their name in it.

| Route | Who |
|---|---|
| `GET`, `PUT /api/organiser/me`, `POST …/photo`, `POST …/send` | the signed-in person, their own only |
| `GET`, `PUT /api/organiser/trips/:code`, `GET …/numbers` | the live organiser, with the plan's own key of the member who opened it (`group_plan.opened_by`; before that, of one who organises it); otherwise 404 |
| `GET /api/organiser/earnings`, `GET /api/organiser/statement?month=` | an approved organiser, paused or not, their own only |
| `GET /api/organisers/:slug` | anyone; `{ paused: true }` alone while paused |
| `GET /api/admin/organisers`, `POST …/:id/pause` | sys-admins |

## A trip open to join

- On `group_plan`: `organiser_id`, `opened_at` (set once, never cleared), `open_now`, `open_places`, `open_until`, `open_listed`. On `group_member`: `share_phone`.
- **Size:** `setTrip()` sets the plan's group to the places on opening and to the people in on closing; while open, `changeRosterIn()` and `leaveGroup()` never shrink it. The planner's save sets the places, and moves the last day with the trip's.
- `openState()` (shared, pure) says open, full, closed, booked or paused. `checkRoom()` asks it again under the plan's row lock, where joining takes its places (`changeRosterIn()`).
- **A stranger's view:** `groupView()` answers anyone without a member's token with `lockedView()` plus `strangerTrip()`, once `opened_at` is set. Add a field there only if a stranger may read it; `tests/unit/organisers/organisers.test.ts` and `scripts/organiser-check.mjs` guard it.
- `POST /api/groups/:code/join` takes `with` (first names) and `sharePhone`. Room is asked before the code is used up, and answered the same whether or not the number is in the trip; `back: true` is someone already in, on another phone, and only their code says whether they are.
- With `NUXT_GROUP_JOIN_CODE=false`, or a number outside Ghana, nobody can take over a member of an opened trip.
- Codes: 40 an hour per address and 120 per trip, joins 60 an hour per address, because a church or a school shares one connection; 3 an hour per number as before.
- Prices on tickets are kept for a minute for a plan as it stands (`openPrice()`).

## Their share (#992, D429)

- `affiliate.organiser_id` (0135) ties one affiliate row to one organiser. `ensureShareRow()` makes it at approval, or the first time a booking or their page asks. Everything after a booking carries that row is the affiliates' code: `recordAffiliateEarnings()`, the part refund, the Monday list, withholding and statements ([38](38-payouts.md)).
- `earningRowOf()` is the one test of whether a booking made now earns: page open, row active, a share above 0. `submitBooking()` asks it for the plan's organiser (`planEarnsFor()`) before any code or link; `linkedAffiliate()` asks it for a page's link. The terms are copied onto the booking, so a pause or a new share changes nothing already booked.
- The page leaves `ref` (`o-<slug>`) on the phone through `useCameFrom`, not in the address. It never takes money off (`planQuote.ts`).
- `earningsView()` (shared, pure) turns bookings into the page's lines, the next payment and its Monday. `organiserEarnings()` reads them. Add a field only if it is theirs: never a guest, a price, a margin or a rate.

## Pages

`/o/<slug>` (indexed, `ProfilePage` JSON-LD), `/organise`, `/organise/earnings`, `/organiser-agreement` (draft, not indexed). `/g/<code>` shows `OpenTrip` to someone new, then `OpenTripJoin`; members keep the group page with `OpenTripIn` on it, and the organiser's `OpenTripSheet`. The planner's largest group is `useLargestGroup()` (D418).

## Before it goes live

The lawyer reads the organiser agreement and the privacy notice's paragraph. New words in the agreement need a new `ORGANISER_AGREEMENT`.

## Known limits

- A number outside Ghana joins unchecked (D161). Someone who types another person's foreign number is told if it is in the trip.
- An organiser can take a person off the list, but not out of the plan (#1065).
- Not in the sitemap, `llms.txt` or `/api/v1` yet (#1066). A sys-admin sets where an organiser is paid; they can't themselves yet (#1231).
