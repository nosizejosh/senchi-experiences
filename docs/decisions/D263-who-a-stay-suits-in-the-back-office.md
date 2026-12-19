## 2026-12-19 — D263: Owners and admins set who a stay suits on its page; occasions must exist, and an emptied fit stays empty
- **Decision (#208):** A stay's page in the catalogue gains **Who it suits**, the fit the planner's suggestions read (D46 to D48), for the host's owners and admins (members read it):
  - **Occasions:** chips for every theme, bookable, interest-list or hidden, saved as theme slugs. One that doesn't exist is refused; one the fit already names that has since gone shows as "(no such occasion)" so it can be taken off.
  - **Feel:** quiet, lively, romantic, family, group, solo, work. Guests ask only for Quiet or Lively; the rest describe the stay.
  - **Price band:** Light, Middle, A treat, or **Let the price decide** (no band: `bandOf()` works it out from the price a guest a night, with the limits in System → Suggestions).
  - **Booked together as:** the `together` key shared by units at one place (lower-case letters, digits and dashes, up to 40; typed capitals are lowered). The page lists the keys the host's other stays use, with their names, to pick from.
  - **Best for:** how many it suits when fewer than its Max guests (the studio sleeps 2, suits 1, D47); as many as it sleeps is the same as empty.
  - `PATCH /api/host/:slug/products/:id` takes `stayFit`, only for a night's stay, checked by `cleanStayFit()` (`layers/catalogue/shared/utils/stayFit.ts`) and audited with the fit saved. A fit emptied on purpose is stored as `{}`, not null, so the test seed (which fills only a null fit) never puts the old one back.
- **Why:** #207 left `stay_fit` to the test seed. Senchi's real listings and any partner lodge with several unit types need it set by the people who know the place, before they go live.
- **Replaces:** "Set by the test seed for now" in `docs/code/20-catalogue-schema.md`.
