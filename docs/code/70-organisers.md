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
- **A stranger's view:** `groupView()` answers anyone without a member's token with `lockedView()` plus `strangerTrip()`, once `opened_at` is set. It names the town the trip is in, for the link's words (#1198), never where to meet. Add a field there only if a stranger may read it; `tests/unit/organisers/organisers.test.ts` and `scripts/organiser-check.mjs` guard it.
- `POST /api/groups/:code/join` takes `with` (first names) and `sharePhone`. Room is asked before the code is used up, and answered the same whether or not the number is in the trip; `back: true` is someone already in, on another phone, and only their code says whether they are.
- With `NUXT_GROUP_JOIN_CODE=false`, or a number outside Ghana, nobody can take over a member of an opened trip.
- Codes: 40 an hour per address and 120 per trip, joins 60 an hour per address, because a church or a school shares one connection; 3 an hour per number as before.
- Prices on tickets are kept for a minute for a plan as it stands (`openPrice()`).

## Their share (#992, D429)

- `affiliate.organiser_id` (0135) ties one affiliate row to one organiser. `ensureShareRow()` makes it at approval, or the first time a booking or their page asks. Everything after a booking carries that row is the affiliates' code: `recordAffiliateEarnings()`, the part refund, the Monday list, withholding and statements ([38](38-payouts.md)).
- `earningRowOf()` is the one test of whether a booking made now earns: page open, row active, a share above 0. `submitBooking()` asks it for the plan's organiser (`planEarnsFor()`) before any code or link; `linkedAffiliate()` asks it for a page's link. The terms are copied onto the booking, so a pause or a new share changes nothing already booked.
- The page leaves `ref` (`o-<slug>`) on the phone through `useCameFrom`, not in the address. It never takes money off (`planQuote.ts`).
- `earningsView()` (shared, pure) turns bookings into the page's lines, the next payment and its Monday. `organiserEarnings()` reads them. Add a field only if it is theirs: never a guest, a price, a margin or a rate.

## The organiser's reward (#1100, D493)

Whoever books a shared plan, a tour organiser's or anyone's, gets their place free once enough people have paid their own share. Off unless `rules.organiser_reward` is on.

- **The sums** are pure, in `layers/organisers/shared/utils/organiserReward.ts`. `rewardPesewas()` is the only place that says how much, and the only guard on what is owed: the partners' rates, the host's own stops in full, the taxes, Paystack's fee and money given back by hand. It answers the whole place or 0, never a part. Don't show an organiser why it is 0: that is our margin.
- **The terms** are copied into `booking.rules.organiser_reward` at submit (`rewardKept()`). Everything after reads them there (`rewardTermsOf()`), never the setting.
- **It is given** by `applyOrganiserReward()`, the first thing `advanceAfterPayment()` does, inside the payment's transaction and under the booking's lock. It moves the total, the deposit or the balance, the organiser's share and the taxes together, and sets `booking.organiser_reward_pesewas` (0161), which is also what stops a second one. It traces `booking.organiser_reward`.
- **What the organiser had paid** goes back by `refundOrganiserPlace()` (`settleCharge.ts`), after the receipt is queued, for a gift card's payment too. It reserves what is over their share in one transaction, asks for it once, never throws, and leaves a refused one to a person.
- `organiser_reward_pesewas` is part of `discount_pesewas`. `booking_discount_check` wants a reason beside money off, so a booking with no code gets `ORGANISER_PLACE` as its `promo_code`: lower case with a hyphen, which no code can be. Anything that adds up what codes gave away takes `organiser_reward_pesewas` off first (R10 does).
- **The plan's page** gets `reward` in `groupView()`, for people in the plan only: a state and counts, never an amount. `rewardWords()` is all it says.
- **A new day or stop (#1334).** `rewardAfter()` says what a change would do to it, before anything is saved: `short` (it is off the price, and the new price is under what is owed, by so much), `lost` (the plan promises it, and it no longer fits), or nothing when it is as safe as it was. It takes the change as `TripChange` and works the trip out as it would be, its taxes too. A stop swapped for the weather counts as what whoever ran it keeps, as their payout does.
  - **Changing the date:** the preview's `reward` has it, and `moveBooking()` moves nothing unless `reward` in the body is the same `key` (409 with `data.reward`). A kept price has nothing to say. A lost promise sets `dayChanged` in the booking's terms, and the plan says why. `booking.date_changed` has `belowOwedPesewas`.
  - **For the weather:** `changeOffers()` leaves out a choice that would do either, since nobody of ours reads it before the guest asks. With nothing else to offer, the card says to ask us.
  - **Not covered:** a change asked for before the eighth person paid, or two asked for at once that fit one by one. Each applies as it was asked.
- **Checks:** `tests/unit/organisers/organiser-reward.test.ts`, `scripts/organiser-reward-check.mjs`, and `scripts/weather-shares-check.mjs` for the weather.

## Pages

`/o/<slug>` (indexed, `ProfilePage` JSON-LD), `/organise`, `/organise/earnings`, `/organiser-agreement` (draft, not indexed). `/g/<code>` shows `OpenTrip` to someone new, then `OpenTripJoin`; members keep the group page with `OpenTripIn` on it, and the organiser's `OpenTripSheet`. The planner's largest group is `useLargestGroup()` (D418).

## Search engines and assistants (#1066)

`publicOrganisers()` is the one list: approved, not paused, while the switch is on, read at each request so a pause takes someone off at once (what a crawler or a browser kept is its own, for up to 10 minutes). The sitemap has their page, `llms.txt` and `llms-full.txt` their name and line under **Group trips to join**, and nothing at all while there are none. `GET /api/v1/trips` gives the trips their pages list (`listedTrips()`, `v1Trip()`, [31](31-public-api.md)): at most 50, soonest first, never who is going or where to meet. A trip not shown on its organiser's page, closed, booked or of a hidden occasion isn't in it. What an organiser typed isn't passed on: stops are our own names for them, and a title with a link or a number gives way to the occasion's name (`organiserLine()`). A plan as it stands is worked out once a minute, five at a time.

## Before it goes live

The lawyer reads the organiser agreement and the privacy notice's paragraph. New words in the agreement need a new `ORGANISER_AGREEMENT`.

## Known limits

- A number outside Ghana joins unchecked (D161). Someone who types another person's foreign number is told if it is in the trip.
- A sys-admin sets where an organiser is paid; they can't themselves yet (#1231).
