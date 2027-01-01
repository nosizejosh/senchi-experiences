# 94 The content queue

Photos guests allowed and new partners' launch kits, with the words the Growth desk drafts for both (#1101, D512, D513). The app posts and sends nothing. The album is [49](49-memories.md), the gateway [72](72-ai-gateway.md), the inbox [76](76-playbooks.md#the-approvals-inbox); the manual page is [85 The content queue](../manual/85-content-queue.md).

## Files

| File | What it does |
| --- | --- |
| `layers/memories/shared/utils/contentQueueYes.ts` | When a guest is asked, and `PHOTO_USE_VERSION`: the words they said yes to. All the album's page loads of this |
| `layers/memories/shared/utils/contentQueue.ts` | Pure: `whyNotPhoto()`, `readContent()`, `contentProblem()`, `contentCopies()`, `contentFileName()`, the links |
| `layers/memories/shared/utils/contentQueueRules.ts` | Its settings, `rules.content-queue` |
| `layers/memories/server/lib/contentQueueWork.ts` | What the model is asked, word for word. No database, so the test set asks the same |
| `layers/memories/server/utils/contentQueuePhotos.ts` | **The only way a photo leaves an album.** `photoNow()`, `photosToWrite()`, `photoBytes()`, `stopContentFor()` |
| `layers/memories/server/utils/contentQueueKits.ts` | New partners, and what a kit can be made of |
| `layers/memories/server/utils/contentQueuePartner.ts` | A partner's own approved kit, and its picture, for its owner and admins (#1364) |
| `layers/memories/server/utils/contentQueue.ts` | Drafting, taking out, the picture to download, the page |
| `layers/memories/server/utils/contentQueueApproval.ts` | The inbox's kind `content`, and `sourceOf()`: what an item stands on, now |
| `layers/memories/app/components/MemoriesAllow.vue` | The guest's sheet. Its words are fingerprinted |
| `layers/memories/app/components/admin/AdminContentQueue*.vue` | The form before a draft, and one item |
| `layers/concierge/server/prompts/growth-{photo,kit}.v<n>.ts` | The desk's instructions, a file a version |

Outside its own files: `allow` and `take_back` in the album's `act.post.ts`, and `publicOk`, `canAllow`, `canTakeBack` in `albumView()`.

## Tables

- **`memory_item`**: `public_ok_at`, `public_ok_words`, `public_ok_ai`, and `public_no_by`: who else said Not in our story, each by their own id. `hide` adds the one who says it, `unhide` takes out only the one who does, and `allow` is refused while anyone is there, whatever `hidden_from_story` says. The database refuses a permission on a clip or the photographer's set, or without its words.
- **`content_item`**: 82Brands' own, row-level security on with no policy. `post` names a `memory_item` and goes with it (cascade). `kit` names a partner, a product and a photo. One at a time for each photo and each partner, by unique indexes. No name, and no copy of a picture. `words` is what the desk wrote or a person settled on; `edited` is a change that waits for a yes.

## The gate

`photoNow(id)` reads a photo only where `public_ok_at` is set, then asks `whyNotPhoto()`: its adder left, Not in our story, a quiet occasion, the album ended, the trip not over. Nothing is cached. It is asked again each time one is shown, drafted, approved, copied or downloaded. A new reader goes through it: `one-way-doors.test.ts` lists the file that may reach the store.

`stopContentFor()` is called where a no is said (`take_back`, `hide`), so everything written goes in the same request (`GONE`). Removing the photo and the album's end take the row with them. When its adder leaves the plan, the gate sees it at once, and `clearLeaversContent()` clears the words that night, in the albums' own job.

## The approval holds a fingerprint

An approval is kept, shown and emailed, and a guest's no can't reach it. So its input is `{ item, version, words }` with `words` a SHA-256 (`wordsPrint()`), and its lines never say what is in the picture or where agreements are kept. `wordsOf()` finds the words it is about, in `edited` or `words`. The seal still covers them: other words, another fingerprint. The kind's `there` makes the inbox offer no Approve, and say where to.

A person's change goes to `…/items/:id/words`: it is kept in `edited`, then the approval's own `edit()` holds it to the rules and takes its fingerprint. One person at a time (`alone()`), and only onto the words they opened: the seal they send is the approval's now, or it is refused. Refused by a rule, `edited` is about no approval and is never used.

## An item's states

| State | How it ends |
| --- | --- |
| `writing` | Written, or failed. Cut off by a stop: after 15 minutes **Write it again** takes it up |
| `written` | In the inbox: approved, declined, run out, or closed with nothing left to do. The last three can be asked for again. Cut off before it was asked for, it shows as **Ran out**, and **Ask again** puts it there |
| `ready` | Copied and downloaded by a person, while the gate allows it. Never written over |
| `failed` | The Growth desk was refused or broke a rule twice. A person has the task |
| `off` | A guest's no, or taken out by hand: words cleared. The photo can be picked again, if still allowed |

`version` goes up with each writing and each **Ask again**, and the approval holds it: a yes to older words finds nothing to do.

## Routes (sys-admins)

All but the first need two-step sign-in.

| Route | What |
| --- | --- |
| `GET /api/admin/content-queue` | Photos to write for, partners without a kit, items |
| `GET …/photos/:id` | An allowed photo's bytes (`?small=1` for the small one), named `not-approved-…`; 404 for any other. Each is an event, `memory.photo_opened` (`looks.ts`) |
| `POST …/photos/:id/draft` | `{ shows, people, peopleWhere?, made }` |
| `POST …/kits` | `{ partner, product, photo, made }` |
| `POST …/items/:id/words` | `{ seal, words }`: a person's change, every part |
| `POST …/items/:id/again`, `/ask`, `/out`, `/used` | Write again, ask for the yes again, take out, "I published it" |
| `GET …/items/:id/picture` | The approved picture as a JPEG file, named |

Approve is the inbox's own route.

**The partner's side (#1364),** for that business's owner and admins (`requirePartnerAccess(event, { answer: true })`), and nobody else, sys-admins included: they have the queue.

| Route | What |
| --- | --- |
| `GET /api/partner/:slug/launch-kit` | `{ kit }`: the message whole, its tagged link, the picture; or null |
| `GET /api/partner/:slug/launch-kit/picture` | The JPEG file, named as the queue names it; 404 once there is no kit. An event, `content.downloaded` |

`kitOf()` asks everything again on each read: the queue on, the item a kit, theirs and `ready`, its product on sale and its photo still on it (`sourceOf()`). So a kit goes from their Home by itself, and nothing tells them it came: the approval says they can take it. `PartnerLaunchKit.vue` is the card, on `PartnerHome.vue`.

## To change something

- **The guest's words:** change `MemoriesAllow.vue`, set the `PHOTO_USE_VERSION` the unit test prints, and read the privacy notice beside it. Yeses already given keep their version.
- **What can't be published:** `contentProblem()`, with a row in `content-queue.test.ts`. The Growth desk's test set is held to it too, so a run on file no longer counts.
- **The desk's instructions:** the next version's file ([72](72-ai-gateway.md#to-change-something)).

## Checks

- `tests/unit/memories/content-queue.test.ts`; "the content queue" in `one-way-doors.test.ts`; `tests/ai/sets/growthWork.ts` in the Growth desk's test set.
- `scripts/content-queue-check.mjs` (smoke, company group), with a stand-in model that breaks the rules in turn; also axe on the guest's sheet, the page and the partner's card, at both widths. `scripts/api-cross-tenant.mjs`: another organisation's owner gets no kit.
- **Before the Growth desk can be switched on,** its set has to pass with the real model and be filed ([72](72-ai-gateway.md#the-test-sets-1094-d436)).
