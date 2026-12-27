## 2026-12-27 — D422: A solid button under the pointer goes to its own hover colour, never paler

- **Decision (#1059):**
  - **Hover and pressed come from the design system.** In the back office and partner mode, a solid primary, danger, success or warning button goes to its `-hover` token with the pointer on it and while pressed (`app/app.config.ts`). Nuxt UI's own 75% fade is not used.
  - **Three new tokens,** made the way `primary-hover` was from `primary`: `danger-hover` `#9e1f15`, `success-hover` `#16633c`, `warning-hover` `#764d00` (12% darker), and in dark `#ffaaa3`, `#88dbab`, `#eec377` (about a quarter lighter, since the label is dark there). The same in every mode, as their colours are.
  - **In a theme preview the button keeps its colour.** On System → Themes each occasion's **Edit** is drawn in that occasion's accent, with its own label colour, light or dark. A darker accent helps a light label and hurts a dark one, so there the button doesn't change colour under the pointer (it faded to 75% before, as low as 3.6:1). The pointer and the focus ring still show it.
  - **Any other solid colour waits for a token.** No page uses a solid info or secondary button; the unit test fails one until it has a hover token and a line in `app.config.ts`.
  - **The check has the pointer on a button.** The back office's accessibility gate measures the first solid button of each colour on every page with the pointer on it, light and dark.
- **Why:** with the pointer on Save, a white label sat on 75% of the colour over the page: 3.7:1 for primary and under 4.5:1 for all four, on both light surfaces. Axe measures a page at rest, so the gate never saw it. Destructive buttons were the worst placed: the moment before a delete is when the label most needs reading.
- **For the design system (Brand):** `layers/themes/design/tokens.json` is a copy of the design system's tokens (D36). The three new ones need adding to the Show Up And Go design system so the two stay the same; until then the copy is ahead by these three.
- **Replaces:** nothing. It extends #471's fix (D143) from colours at rest to colours under the pointer.
