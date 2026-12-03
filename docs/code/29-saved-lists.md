# 29 Saved lists: hearts, named lists and save counts (#229, D51)

Guests save stays, things to do and occasions into named lists kept on their phone, plan or share a list, and each heart on a product is counted anonymously for the host. Staff-facing: `docs/manual/08-guest-site.md` (Saved).

## Files

| File | What it does |
| --- | --- |
| `layers/catalogue/shared/utils/savedLists.ts` | Every rule, as pure functions: `addTo` (last list, or a new "My saves"), `removeFrom` (one list or all), `createList`, `renameList`, `deleteList`, `readSaved` (stored state made safe), `shareQuery` / `readShared` / `keepShared`, `planFrom`. Caps: 20 lists, 100 items, names 40 characters. Tested in `tests/unit/catalogue/savedLists.test.ts` |
| `layers/catalogue/app/composables/useSaved.ts` | The state in `localStorage` (`senchi:saved:v1`), shared across the page (`useState`) and across tabs (the `storage` event). A save or unsave of a product also calls `POST /api/saves` with `keepalive` |
| `layers/catalogue/app/composables/useSaveSheet.ts`, `components/SaveListSheet.vue` | One "Save to a list" sheet for the whole site (mounted in the guest layout): tick lists, or type a name and Create |
| `layers/catalogue/app/components/SaveHeart.vue` | The heart: `on-photo` on cards (StayCard, Near you, occasion cards, the Saved page), `plain` with a label above a product page's photos. Toasts: "Saved to <list>" with Change list and Undo; "Removed … from your saves" with Undo |
| `layers/catalogue/app/components/SavedLink.vue` | The header's heart and count, to `/saved` |
| `layers/catalogue/app/pages/saved.vue` | The lists (chips), each list's stays, things to do and occasions with fresh names and prices from `GET /api/experiences` and `GET /api/themes`, "No longer available" for anything unpublished, and the actions. `?name=&items=` shows a shared list read-only with **Keep this list** |
| `layers/catalogue/server/api/saves.post.ts` | `POST /api/saves` `{ product, saved }`: published products only; upserts today's row (Ghana date) adding to `saves` or `unsaves`; 60 a minute per address |
| `server/database/schema/catalogue.ts` → `product_save_day` | `organization_id`, `product_id`, `on_date`, `saves`, `unsaves`; one row per product per day; RLS read for the host's and the supplier's members, written only by the server (migration 0019) |
| `layers/catalogue/server/api/host/[slug]/products/index.get.ts` | Adds `saves30` (sum of saves over 30 days) to each product; the catalogue list shows it as **Saves (30 days)** |

## How a heart behaves

1. Not saved: `save()` puts it first in the last-used list (creating "My saves" the first time) and sets that list as last. The toast says which list.
2. **Change list** opens the sheet. Ticking a list adds the item there and makes it the last list; unticking takes it out of that list only. A new name that matches a list (any case) reuses it.
3. Saved anywhere: the heart is filled. Tapping it removes the item from every list; Undo puts it back in each list it was in.
4. Counting: a product's first save (from not saved anywhere) sends `saved: true`; removing it from the last list it was in sends `saved: false`. Moving between lists, occasions, and keeping a shared list are not counted.

## Planning and sharing

- `planFrom(list)`: the first saved stay with up to 10 things to do → `/plan/stay-by-the-volta?stay=&with=` (D49); things to do only → `/plan/lake-day-out?with=`; only occasions → the first occasion's page. The planner (`fromStaysDoor` in `docs/code/27-planner.md`) now accepts `with` without `stay`: "Here's your day: …".
- Share on WhatsApp opens `wa.me` with `…/saved?name=<list>&items=p:slug,o:slug`. Nothing else is in the link. Opening it shows the list with hearts; **Keep this list** adds it as a list of the same name (merged into one of yours with that name).

## Limits

- Lists are per browser until guest sign-in (slice 3), when they'll move to the account.
- Partners see their counts when the partner back office arrives; the API already scopes by host.
- Planner options have no heart yet.
