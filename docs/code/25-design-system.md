# 25 Design system in code: tokens, modes and Nuxt UI

The platform's design system (D36, https://claude.ai/artifact/Lmcg6tGJW6YrP8Zv8zjBt5) is where colours, type, spacing, radius, the voice and the components are designed. This page is how the code uses it (#139).

## Where the values live

| File | What |
| --- | --- |
| `layers/themes/design/tokens.json` | A copy of the design system's `tokens.json`: colours for the three modes, type, spacing, radius, shadows, sizes. The design system artifact is the source; update this copy when the system changes. |
| `scripts/design-css.mjs` | Turns the tokens into CSS: `node scripts/design-css.mjs`. |
| `app/assets/css/design-system.css` | Generated. Every token as a `--ds-<name>` variable, per mode. Don't edit it by hand: `tests/unit/themes/design-system.test.ts` fails when it is out of date. |
| `app/assets/css/design-system-dark.css` | Generated too: the `dark` values for the back office and partner modes (D303). Imported by `backoffice.css` only. |
| `app/assets/css/main.css` | The stylesheet on every page (guest pages load only this, #243): Tailwind for the guest layers, imports the tokens, maps Nuxt UI's variables to them and draws the focus ring. No Nuxt UI. |
| `app/assets/css/theme-tokens.css` | The Tailwind theme both sheets share: utilities such as `bg-ds-primary`, `text-ds-ink-muted`, `rounded-ds-l`, `shadow-ds-float`, the theme-skin utilities and the back office's font. |
| `app/assets/css/backoffice.css` | Nuxt UI and utilities from every layer, loaded by `app/components/BackofficeShell.vue` on back-office and sign-in pages only. |
| `layers/themes/shared/utils/themeSkin.ts` | `DEFAULT_THEME_TOKENS` is the guest mode (surface, surface-muted, ink, primary, on-primary, Plus Jakarta Sans, radius-m). The test keeps it equal to the tokens. |

## The logo (#917, D385)

"Go!" in one shape: a G, a tilted location pin at its top right as the exclamation, and the dot where the pin lands. Show up, and go. It replaced the ring of people on 26 December 2026.

| File | What |
| --- | --- |
| `layers/themes/shared/utils/brandMark.ts` | The one drawing: `full` (40 px and up) and `small` (heavier, with a wider hole in the pin: the header and the favicon) |
| `layers/themes/app/components/SiteWordmark.vue` | The header's wordmark: the mark, and the name from `useSiteBrand()` as real text on two lines. The pin isn't part of the name, so assistive tech doesn't hear it. The line beside it (D420) comes from the two tagline settings. Quiet occasions (`data-motion="still"`) show the mark all in ink, with its pin, and their own line, or none |
| `layers/themes/design/logo/` | SVG files for print, social pages and partners: marks, the wordmark and the short form in outlines, each on white and on colour (`-on-colour`: white and sun); the mark and the wordmark also all white (`-white`, for an occasion's accent) and calm; the calm mark also in white. `wordmark-line*` and `wordmark-calm-line*` carry the line beside the name, "Have fun" and "Be there" (D420) |
| `scripts/brand-icons.mjs` | Draws all of those, `public/icons/` and `public/favicon.ico` from `brandMark.ts` and the tokens. `tests/unit/themes/brand-mark.test.ts` fails when a file or an icon is out of date |

- **Colours:** the G and the pin in `lagoon-deep`, the dot in guest `primary`, words in `ink`. On lagoon or a photo: the G, the pin and words white, the dot `sun`. On an occasion's accent: all white, the `-white` files. No other colours.
- **Room:** keep the dot's width clear around the whole logo. Don't draw the mark under 16 px, or the wordmark under 15 px type.
- **Calm version** (the same logo all in `ink`, its pin too, D420) for anything about a death, and for receipts, quotes and invoices.
- **The logo never stands without its line** where no page explains it (social profiles, posters, video endings): use the `-line` files, so "Go" isn't read as "leave" (D420). The mark alone is for icons.
- **In words, the name has no exclamation:** Show Up And Go. The pin is the logo's only one, so none follows "Go" beside it.
- **A rename:** the header follows the settings by itself. The files hold the name in outlines: a designer draws it again in `wordmark.svg` and `short.svg`, as **one path** right after the mark's group, and sets where the name ends (`wordmark` and `short` in the script) and the test's count of shapes. A new line is the same: the last path of `wordmark-line.svg` or `wordmark-calm-line.svg`. The script then sets the mark beside it and writes the other colours. A new mark is new numbers in `brandMark.ts`.

## Modes

The mode is `data-mode` on `<html>`. The design system's own preview calls it `data-theme`, but here `data-theme` already names the occasion (docs/code/21).

| Mode | Set by | Used on |
| --- | --- | --- |
| `guest` | `useThemeSkin()` on every guest page; also the `:root` default | Home, occasion, experience and partner pages, sign-in |
| `backoffice` | the admin layout, for hosts and the platform | `/admin/<org>` |
| `partner` | the admin layout, for a partner-only organisation | `/admin/<partner>` |

An organisation that is both host and partner is shown in back office mode.

## How Nuxt UI follows

- **Light mode:** `--ui-primary` is the mode's `primary` (ember for guests, deeper ember in the back office, deep lagoon for partners). In `backoffice` and `partner` modes, Nuxt UI's surfaces, text and borders come from the tokens too.
- **Colours on their own tint:** Nuxt UI's subtle and soft badges and alerts draw a colour as text on a 10% tint of itself. `tests/unit/themes/design-system.test.ts` keeps primary, warning, error, success and info at AA (4.5:1) that way on `surface`, `surface-raised` and `surface-muted` in the back office and partner modes (D143, #471, D246). A token change that fails it is made a shade darker, not exempted.
- **Solid buttons under the pointer (#1059, D422):** Nuxt UI fades a solid button to 75% of its colour on hover and while pressed, which takes its label to 3.6:1 to 4.3:1 on the light surfaces. `app/app.config.ts` sets hover and pressed from the tokens instead: `primary-hover`, `danger-hover`, `success-hover` and `warning-hover`, each 12% darker than its colour in light mode and about a quarter lighter in dark. The unit test keeps the four at AA, fails a solid button in any other colour until it has a hover token, and `scripts/axe-check.mjs` with `AXE_BACKOFFICE=1` puts the pointer on the first solid button of each colour on every back-office page, light and dark, and measures it. A solid neutral button is ink at 90% and needs nothing. Primary goes through `--ui-primary-hover` (`backoffice.css`): `primary-hover` everywhere except inside a theme preview (`.theme-scope`, the Edit button on System → Themes), where the button is the occasion's own colour and keeps it under the pointer, since its label may be dark and darker would then be worse.
- **Guest pages:** these set all their `--ui-*` variables inline from the theme (`useThemeSkin`). That inline style wins, so an occasion's accent still re-skins buttons on its page.
- **Dark mode (#143, D303):** back office and partner modes only, chosen in the user menu (**Appearance**), light by default. `useBackofficeAppearance()` keeps the choice in a cookie and the admin layout sets `.dark`; `backoffice.css` maps Nuxt UI's variables to the dark tokens, with `--ui-text-inverted` set to `on-primary` because the solid colours are light there. Guest and sign-in pages are never dark. In new back-office screens use Nuxt UI's variables or `--ds-*`, never a fixed colour.
- **Fonts:** the app font is Plus Jakarta Sans (400–800, self-hosted by @nuxt/fonts). Theme heading fonts fall back to a serif or a sans depending on the font, so nothing flashes from sans to serif while fonts load.

## Rules for new guest screens

- Use `--ds-*` (or the `ds` utilities) and the theme variables. Never hard-code a colour.
- Sun, mango, lagoon and hibiscus are fills only, too pale for text on white. The test checks this.
- Main buttons are `primary`, or the occasion's accent on an occasion page. Quiet buttons are ink on a raised surface.
- The guide speaks as "I" (the design system's Voice section).
- Nothing smaller than the label style, 13 px; sentences at 16 px (#190). In guest mode `main.css` sets Tailwind's `--text-xs` to 13 px, so `text-xs` is safe there; the back office keeps 12 px for dense tables. Write scoped CSS sizes as `0.8125rem` or more.
- Hosts don't re-brand guest pages until the paid host brand add-on is built (D38, #142).

## Tickets and passes (#1072)

Every ticket and pass is `<DsTicket>` (`layers/themes/app/components/DsTicket.vue`). No page draws its own notch or perforation; `tests/unit/themes/ticket.test.ts` fails one that does.

- **The rule:** a ticket's edge is one unbroken outline that goes round each notch. Nothing (a border, a hairline, a shadow, a background) is drawn across a notch. The notch is a real hole, a CSS mask, so the ground behind shows through it.
- **Forms:** `variant="outlined"` (a hairline on the page's own colour: occasion pages) or `"filled"` (a solid ticket on any ground: passes); `stub="start"` or `"end"`; `as` for the element (`li`, `section`). Slots: `stub`, the default, and `aside` (a photo after the details). With no `stub` slot there is no perforation and no notch.
- **Look:** set on the ticket with `--tk-fill`, `--tk-line`, `--tk-edge`, `--tk-perf`, `--tk-stub`, `--tk-radius`, `--tk-notch`; the page keeps its own class (`.ticket`, `.pass`) for them and for the colour of the words.
- **No JavaScript:** it works inside `hydrate-never` sections (#248).
- **Limits:** the mask clips anything hanging outside the ticket, so focus rings sit inside it. Check a new use in Chrome at 1.5 and 2.625 pixels a point, and in Safari.
- A dot that only looks like a notch to the test says so in its rule: `/* not a notch */`.

## Before showing Josh a mark or a picture

No check can judge a drawing, so do these two things first (#870):

- Give the picture alone, with no name or brief, to a fresh reader (a subagent) and ask what it is. If the answer isn't what it is meant to be, draw it again. A ring of seven people read as petals.
- Show options that differ in idea, not only in style, and say which one you would pick and what is weak about it.

## Changing a token

1. Change it in the design system (a design change, reviewed there).
2. Copy its `tokens.json` to `layers/themes/design/tokens.json`, keeping each colour's `dark` value (the canvas doesn't hold them yet).
3. Run `node scripts/design-css.mjs`, then `npm run test:run`. The contrast checks run for every mode.
4. If a guest-mode colour changed, update `DEFAULT_THEME_TOKENS` to match (the test says which).
